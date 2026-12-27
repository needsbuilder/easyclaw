import { spawn } from 'child_process'
import { BrowserWindow, shell } from 'electron'
import { readFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { restartGateway } from './gateway'
import {
  buildMcpLoginArgs,
  buildMcpSetPayload,
  createLineAccumulator,
  evaluateMcpServerStatus,
  extractAuthUrl,
  isAuthorizedRendererUrl,
  isLaunchMatchingEndpoint,
  isPassiveDoctorHealthy,
  isPluginInstalledFromList,
  isPluginInstalledInConfig,
  isTrustedAuthUrl,
  isValidKlingMcpRegion,
  KLING_MCP_PRESETS,
  LOGIN_TIMEOUT_MS,
  maskOAuthUrl,
  parseTrailingJson,
  safeOrigin,
  sanitizeLogOutput,
  shouldFallbackPassiveDoctor,
  stripAnsi,
  validateOAuthAuthCode,
  validateOAuthCallbackUrl,
  type KlingMcpCommandResult,
  type KlingMcpLoginOptions,
  type KlingMcpLoginResult,
  type KlingMcpLoginState,
  type KlingMcpPendingMode,
  type KlingMcpPreset,
  type KlingMcpRegion,
  type KlingMcpSetupResult,
  type KlingMcpStatus,
  type LineStreamAccumulator,
  type McpDoctorJson,
  type McpStatusJson,
  type McpStatusServer
} from './kling-mcp-helpers'
import { findBin, getPathEnv } from './path-utils'
import { readWslFile, runInWslStreaming } from './wsl-utils'

export {
  buildMcpLoginArgs,
  buildMcpSetPayload,
  createLineAccumulator,
  evaluateMcpServerStatus,
  extractAuthUrl,
  isAuthorizedRendererUrl,
  isLaunchMatchingEndpoint,
  isPassiveDoctorHealthy,
  isPluginInstalledFromList,
  isPluginInstalledInConfig,
  isTrustedAuthUrl,
  isValidKlingMcpRegion,
  KLING_MCP_PRESETS,
  LOGIN_TIMEOUT_MS,
  maskOAuthUrl,
  parseTrailingJson,
  safeOrigin,
  sanitizeLogOutput,
  shouldFallbackPassiveDoctor,
  stripAnsi,
  validateOAuthAuthCode,
  validateOAuthCallbackUrl
}
export type {
  KlingMcpCommandResult,
  KlingMcpLoginOptions,
  KlingMcpLoginResult,
  KlingMcpLoginState,
  KlingMcpPendingMode,
  KlingMcpPreset,
  KlingMcpRegion,
  KlingMcpSetupResult,
  KlingMcpStatus,
  LineStreamAccumulator,
  McpDoctorJson,
  McpStatusJson,
  McpStatusServer
}

const APPROVAL_POLL_INTERVAL_MS = 2000

const sendLog = (win: BrowserWindow | null, message: string): void => {
  if (!win || win.isDestroyed()) return
  const sanitized = sanitizeLogOutput(message)
  const lines = sanitized
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
  for (const line of lines) {
    win.webContents.send('install:progress', line)
  }
}

const quoteShellArg = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`

export const createAuthUrlDetector = (
  win: BrowserWindow | null,
  enabled: boolean,
  openUrl: (url: string) => Promise<void> = (u) => shell.openExternal(u)
): ((line: string) => void) => {
  let expectUrlNext = false
  let opened = false

  return (rawLine: string): void => {
    if (!enabled || opened) return
    const cleanLine = stripAnsi(rawLine).trim()
    if (!cleanLine) return
    const url = extractAuthUrl(cleanLine, expectUrlNext)
    if (url) {
      expectUrlNext = false
      if (!isTrustedAuthUrl(url)) {
        sendLog(
          win,
          `[Kling AI] Refused untrusted authorization URL origin: ${safeOrigin(url) || 'invalid'}`
        )
        return
      }
      opened = true
      sendLog(win, `[Kling AI] Opening browser to authorize: ${maskOAuthUrl(url)}`)
      void openUrl(url).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err)
        sendLog(win, `[Kling AI] Could not open browser automatically: ${msg}`)
      })
      return
    }
    if (/open this url to authorize/i.test(cleanLine)) {
      expectUrlNext = true
    }
  }
}

const runNativeCmd = (
  win: BrowserWindow | null,
  bin: string,
  args: string[],
  timeoutMs = 120000,
  onStdoutLine?: (line: string) => void
): Promise<KlingMcpCommandResult> => {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      env: getPathEnv(),
      stdio: ['ignore', 'pipe', 'pipe']
    })

    const stdoutLines: string[] = []
    const stderrLines: string[] = []
    const stdoutAcc = createLineAccumulator()
    const stderrAcc = createLineAccumulator()
    let settled = false

    const buildResult = (exitCode: number, extraStderr?: string): KlingMcpCommandResult => {
      if (extraStderr) stderrLines.push(sanitizeLogOutput(extraStderr))
      const stdout = stdoutLines.join('\n')
      const stderr = stderrLines.join('\n')
      const output = [stdout, stderr].filter(Boolean).join('\n')
      return { exitCode, stdout, stderr, output }
    }

    const handleStdoutLine = (line: string): void => {
      onStdoutLine?.(line)
      const safeLine = sanitizeLogOutput(line)
      stdoutLines.push(safeLine)
      sendLog(win, safeLine)
    }

    const handleStderrLine = (line: string): void => {
      const safeLine = sanitizeLogOutput(line)
      stderrLines.push(safeLine)
      sendLog(win, safeLine)
    }

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      stdoutAcc.flush(handleStdoutLine)
      stderrAcc.flush(handleStderrLine)
      child.kill('SIGTERM')
      resolve(buildResult(124, 'Command timed out'))
    }, timeoutMs)

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutAcc.push(chunk.toString('utf8'), handleStdoutLine)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrAcc.push(chunk.toString('utf8'), handleStderrLine)
    })

    child.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const msg = sanitizeLogOutput(err.message || String(err))
      sendLog(win, msg)
      resolve(buildResult(1, msg))
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      stdoutAcc.flush(handleStdoutLine)
      stderrAcc.flush(handleStderrLine)
      resolve(buildResult(code ?? 1))
    })
  })
}

const runOpenClaw = async (
  win: BrowserWindow | null,
  args: string[],
  timeoutMs = 120000,
  options?: { openAuthUrl?: boolean; silent?: boolean }
): Promise<KlingMcpCommandResult> => {
  const detectAuthUrl = createAuthUrlDetector(win, Boolean(options?.openAuthUrl))

  if (process.platform === 'win32') {
    const quotedArgs = args.map(quoteShellArg).join(' ')
    const stdoutLines: string[] = []
    const stderrLines: string[] = []
    try {
      await runInWslStreaming(
        `openclaw ${quotedArgs}`,
        (line) => {
          detectAuthUrl(line)
          const safeLine = sanitizeLogOutput(line)
          stdoutLines.push(safeLine)
          if (!options?.silent) sendLog(win, safeLine)
        },
        timeoutMs,
        (errLine) => {
          const safeErr = sanitizeLogOutput(errLine)
          stderrLines.push(safeErr)
          if (!options?.silent) sendLog(win, safeErr)
        }
      )
      const stdout = stdoutLines.join('\n')
      const stderr = stderrLines.join('\n')
      return { exitCode: 0, stdout, stderr, output: [stdout, stderr].filter(Boolean).join('\n') }
    } catch (err) {
      const msg = sanitizeLogOutput(err instanceof Error ? err.message : String(err))
      if (msg && !stderrLines.includes(msg)) stderrLines.push(msg)
      if (!options?.silent && msg) sendLog(win, msg)
      const stdout = stdoutLines.join('\n')
      const stderr = stderrLines.join('\n')
      return { exitCode: 1, stdout, stderr, output: [stdout, stderr].filter(Boolean).join('\n') }
    }
  }

  const bin = findBin('openclaw')
  if (!bin) {
    const msg = 'openclaw CLI not found in PATH'
    return { exitCode: 1, stdout: '', stderr: msg, output: msg }
  }
  return runNativeCmd(options?.silent ? null : win, bin, args, timeoutMs, detectAuthUrl)
}

const readOpenClawConfig = async (): Promise<Record<string, unknown> | null> => {
  try {
    const raw =
      process.platform === 'win32'
        ? await readWslFile('/root/.openclaw/openclaw.json')
        : readFileSync(join(homedir(), '.openclaw', 'openclaw.json'), 'utf8')
    if (!raw) return null
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
}

export const getKlingMcpStatus = async (): Promise<KlingMcpStatus> => {
  const config = await readOpenClawConfig()
  if (!config) {
    return { installed: false }
  }

  const mcp = config.mcp as Record<string, unknown> | undefined
  const servers = mcp?.servers as Record<string, Record<string, unknown>> | undefined
  const apps = mcp?.apps as Record<string, unknown> | undefined

  const klingServer = servers?.['kling-ai']
  const serverUrl = typeof klingServer?.url === 'string' ? klingServer.url.trim() : undefined
  const serverEnabled = Boolean(klingServer) && klingServer?.enabled !== false

  let region: KlingMcpRegion | undefined
  if (serverUrl === KLING_MCP_PRESETS.cn.mcpUrl) {
    region = 'cn'
  } else if (serverUrl === KLING_MCP_PRESETS.global.mcpUrl) {
    region = 'global'
  }

  const installed = Boolean(klingServer && serverEnabled && region)
  return {
    installed,
    region,
    mcpUrl: serverUrl,
    mcpAppsEnabled: apps?.enabled === true
  }
}

export const setupKlingMcp = async (
  win: BrowserWindow | null,
  region: KlingMcpRegion
): Promise<KlingMcpSetupResult> => {
  if (!isValidKlingMcpRegion(region)) {
    return {
      success: false,
      region: 'global',
      mcpUrl: '',
      error: `Unsupported region: ${String(region)}`
    }
  }
  const preset = KLING_MCP_PRESETS[region]
  const oppositeRegion: KlingMcpRegion = region === 'global' ? 'cn' : 'global'
  const oppositePreset = KLING_MCP_PRESETS[oppositeRegion]
  const existingConfig = await readOpenClawConfig()

  let alreadyInstalled = isPluginInstalledInConfig(existingConfig, preset)
  let oppositeInstalled = isPluginInstalledInConfig(existingConfig, oppositePreset)
  if (!alreadyInstalled || !oppositeInstalled) {
    const listRes = await runOpenClaw(win, ['plugins', 'list', '--json'], 30000, { silent: true })
    if (listRes.exitCode === 0) {
      const listOutput = listRes.stdout || listRes.output
      if (!alreadyInstalled && isPluginInstalledFromList(listOutput, preset)) {
        alreadyInstalled = true
      }
      if (!oppositeInstalled && isPluginInstalledFromList(listOutput, oppositePreset)) {
        oppositeInstalled = true
      }
    }
  }

  const existingEntries = (existingConfig?.plugins as Record<string, unknown> | undefined)
    ?.entries as Record<string, Record<string, unknown> | undefined> | undefined
  const oppositeWasEnabled = existingEntries?.[oppositePreset.pluginId]?.enabled !== false

  if (alreadyInstalled) {
    sendLog(
      win,
      `[Kling AI] OpenClaw plugin (${preset.pluginId}) is already installed; ensuring it is enabled.`
    )
  } else {
    sendLog(win, `[Kling AI] Installing OpenClaw plugin (${preset.pluginSpec})...`)
    const pluginRes = await runOpenClaw(
      win,
      ['plugins', 'install', '--accept-capabilities', preset.pluginSpec],
      120000
    )
    if (pluginRes.exitCode !== 0 && !/already exists/i.test(pluginRes.output)) {
      return {
        success: false,
        region,
        mcpUrl: preset.mcpUrl,
        error:
          pluginRes.output ||
          `Failed to install Kling AI OpenClaw plugin (${preset.pluginSpec}, exit code ${pluginRes.exitCode})`
      }
    }
    if (pluginRes.exitCode !== 0 && /already exists/i.test(pluginRes.output)) {
      sendLog(
        win,
        `[Kling AI] OpenClaw plugin (${preset.pluginId}) already exists; ensuring it is enabled.`
      )
    }
  }

  let disabledOpposite = false
  if (oppositeInstalled) {
    sendLog(
      win,
      `[Kling AI] Disabling opposite region plugin (${oppositePreset.pluginId}) to avoid skill collisions...`
    )
    const disableRes = await runOpenClaw(
      win,
      ['plugins', 'disable', oppositePreset.pluginId],
      30000
    )
    if (disableRes.exitCode !== 0) {
      return {
        success: false,
        region,
        mcpUrl: preset.mcpUrl,
        error:
          disableRes.output ||
          `Failed to disable opposite region plugin (${oppositePreset.pluginId}, exit code ${disableRes.exitCode})`
      }
    }
    disabledOpposite = true
  }

  const pluginEnableRes = await runOpenClaw(
    win,
    ['plugins', 'enable', '--accept-capabilities', preset.pluginId],
    30000
  )
  if (pluginEnableRes.exitCode !== 0) {
    if (disabledOpposite && oppositeWasEnabled) {
      sendLog(
        win,
        `[Kling AI] Rolling back opposite region plugin (${oppositePreset.pluginId}) state...`
      )
      await runOpenClaw(
        win,
        ['plugins', 'enable', '--accept-capabilities', oppositePreset.pluginId],
        30000,
        { silent: true }
      )
    }
    return {
      success: false,
      region,
      mcpUrl: preset.mcpUrl,
      error:
        pluginEnableRes.output ||
        `Failed to enable Kling AI OpenClaw plugin (${preset.pluginId}, exit code ${pluginEnableRes.exitCode})`
    }
  }

  const latestConfig = (await readOpenClawConfig()) ?? existingConfig
  const existingServers = (latestConfig?.mcp as Record<string, unknown> | undefined)?.servers as
    | Record<string, Record<string, unknown> | undefined>
    | undefined
  const existingServer = existingServers?.[preset.mcpName]
  const serverAlreadyExists = Boolean(existingServer)

  sendLog(win, `[Kling AI] Configuring Remote MCP (${preset.mcpUrl})...`)
  const mcpConfigRes = serverAlreadyExists
    ? await runOpenClaw(
        win,
        ['mcp', 'set', preset.mcpName, JSON.stringify(buildMcpSetPayload(existingServer, preset))],
        60000
      )
    : await runOpenClaw(
        win,
        [
          'mcp',
          'add',
          preset.mcpName,
          '--url',
          preset.mcpUrl,
          '--transport',
          'streamable-http',
          '--auth',
          'oauth',
          '--header',
          'X-Kling-Integration=Plugin-OpenClaw',
          '--connect-timeout',
          '30',
          '--timeout',
          '60',
          '--no-probe'
        ],
        60000
      )

  if (mcpConfigRes.exitCode !== 0) {
    return {
      success: false,
      region,
      mcpUrl: preset.mcpUrl,
      error: mcpConfigRes.output || 'Failed to configure Kling AI Remote MCP server'
    }
  }

  const warnings: string[] = []
  const enableRes = await runOpenClaw(
    win,
    ['mcp', 'configure', preset.mcpName, '--enable'],
    30000,
    { silent: true }
  )
  if (enableRes.exitCode !== 0) {
    const msg = enableRes.output || 'Could not confirm server enabled state via mcp configure'
    warnings.push(`MCP enable check failed: ${msg}`)
    sendLog(win, `[Kling AI] Warning: ${msg}`)
  }

  sendLog(win, '[Kling AI] Enabling OpenClaw MCP Apps interactive UI...')
  const appsRes = await runOpenClaw(
    win,
    ['config', 'set', 'mcp.apps.enabled', 'true', '--strict-json'],
    30000
  )
  if (appsRes.exitCode !== 0) {
    const msg = appsRes.output || 'Could not enable mcp.apps.enabled'
    warnings.push(`MCP Apps UI enablement failed: ${msg}`)
    sendLog(win, `[Kling AI] Warning: ${msg}`)
  }

  sendLog(win, '[Kling AI] Restarting OpenClaw Gateway...')
  const gwRes = await restartGateway()
  if (gwRes.status !== 'started') {
    const msg = gwRes.error || `gateway status: ${gwRes.status}`
    warnings.push(`Gateway restart failed: ${msg}`)
    sendLog(win, `[Kling AI] Warning: Gateway restart failed: ${msg}`)
  }

  const verified = await getKlingMcpStatus()
  if (!verified.installed || verified.region !== region || verified.mcpUrl !== preset.mcpUrl) {
    return {
      success: false,
      region,
      mcpUrl: preset.mcpUrl,
      mcpAppsEnabled: verified.mcpAppsEnabled,
      error: 'Kling AI MCP configuration could not be verified in openclaw.json'
    }
  }

  if (verified.mcpAppsEnabled !== true && !warnings.some((w) => w.includes('MCP Apps'))) {
    warnings.push('OpenClaw MCP Apps interactive UI is not enabled (mcp.apps.enabled !== true)')
  }

  if (warnings.length > 0) {
    sendLog(
      win,
      `[Kling AI] MCP server configured (${preset.mcpUrl}) with warnings: ${warnings.join('; ')}`
    )
    return {
      success: true,
      partialSuccess: true,
      warnings,
      region,
      mcpUrl: preset.mcpUrl,
      mcpAppsEnabled: verified.mcpAppsEnabled
    }
  }

  sendLog(win, `[Kling AI] Configured (${preset.mcpUrl}). Next: authorize with OAuth login.`)
  return {
    success: true,
    partialSuccess: false,
    region,
    mcpUrl: preset.mcpUrl,
    mcpAppsEnabled: verified.mcpAppsEnabled
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export const loginKlingMcp = async (
  win: BrowserWindow | null,
  expectedRegion?: KlingMcpRegion,
  options?: KlingMcpLoginOptions & { maxWaitMs?: number; pollIntervalMs?: number }
): Promise<KlingMcpLoginResult> => {
  if (expectedRegion !== undefined && !isValidKlingMcpRegion(expectedRegion)) {
    return {
      success: false,
      state: 'failed',
      output: '',
      error: `Unsupported region: ${String(expectedRegion)}`
    }
  }

  const rawCallbackUrl = options?.callbackUrl?.trim()
  const rawAuthCode = options?.authCode?.trim()
  if (rawCallbackUrl && rawAuthCode) {
    return {
      success: false,
      state: 'failed',
      output: '',
      error:
        'Provide either a callback URL (--callback-url) or an authorization code (--code), not both.'
    }
  }

  let normalizedOptions: KlingMcpLoginOptions | undefined
  if (rawCallbackUrl) {
    const check = validateOAuthCallbackUrl(rawCallbackUrl)
    if (!check.valid || !check.normalized) {
      return {
        success: false,
        state: 'failed',
        output: '',
        error: check.error || 'Invalid callback URL'
      }
    }
    normalizedOptions = { callbackUrl: check.normalized }
  } else if (rawAuthCode) {
    const check = validateOAuthAuthCode(rawAuthCode)
    if (!check.valid || !check.normalized) {
      return {
        success: false,
        state: 'failed',
        output: '',
        error: check.error || 'Invalid authorization code'
      }
    }
    normalizedOptions = { authCode: check.normalized }
  }

  const current = await getKlingMcpStatus()
  const targetPreset = expectedRegion ? KLING_MCP_PRESETS[expectedRegion] : undefined

  if (!current.installed || !current.mcpUrl) {
    return {
      success: false,
      state: 'failed',
      output: '',
      error: 'Kling AI Remote MCP is not configured or is disabled. Configure it first.'
    }
  }

  if (
    targetPreset &&
    (current.region !== expectedRegion || current.mcpUrl !== targetPreset.mcpUrl)
  ) {
    return {
      success: false,
      state: 'failed',
      output: '',
      error: `Selected region (${expectedRegion}) does not match configured server (${current.mcpUrl}). Reconfigure MCP first.`
    }
  }

  const loginArgs = buildMcpLoginArgs(normalizedOptions)

  sendLog(win, `[Kling AI] Starting OAuth login for ${current.mcpUrl}...`)
  const loginRes = await runOpenClaw(win, loginArgs, LOGIN_TIMEOUT_MS, {
    openAuthUrl: !normalizedOptions
  })
  if (loginRes.exitCode !== 0) {
    return {
      success: false,
      state: 'failed',
      output: loginRes.output,
      error: loginRes.output || 'OAuth login did not complete'
    }
  }

  sendLog(
    win,
    '[Kling AI] Checking stored OAuth status (`openclaw mcp status --json --verbose`)...'
  )
  const maxWaitMs = options?.maxWaitMs ?? 60000
  const pollIntervalMs = options?.pollIntervalMs ?? APPROVAL_POLL_INTERVAL_MS
  const deadline = Date.now() + maxWaitMs
  let lastStatusOutput = ''
  let lastEval: { state: KlingMcpLoginState; reason?: string } = { state: 'failed' }

  for (;;) {
    const statusRes = await runOpenClaw(win, ['mcp', 'status', '--json', '--verbose'], 30000, {
      silent: true
    })
    lastStatusOutput = statusRes.output
    const statusJson = parseTrailingJson<McpStatusJson>(statusRes.stdout || statusRes.output)
    const statusServer = statusJson?.servers?.find((s) => s.name === 'kling-ai')
    if (statusRes.exitCode !== 0 || !statusServer) {
      return {
        success: false,
        state: 'failed',
        output: [loginRes.output, statusRes.output].filter(Boolean).join('\n'),
        error: 'Could not verify Kling AI OAuth status from OpenClaw'
      }
    }

    lastEval = evaluateMcpServerStatus(statusServer, current.mcpUrl)
    if (lastEval.state === 'authorized' || lastEval.state === 'failed') {
      break
    }
    if (Date.now() >= deadline) {
      break
    }
    await sleep(pollIntervalMs)
  }

  if (lastEval.state !== 'authorized') {
    const pendingMode: KlingMcpPendingMode =
      /--code\s+<code>/i.test(loginRes.output) && !/--callback-url/i.test(loginRes.output)
        ? 'authCode'
        : 'callbackUrl'
    const manualHint =
      pendingMode === 'callbackUrl'
        ? ' Complete browser approval or paste the redirect callback URL (--callback-url) below if redirect could not reach localhost.'
        : ' Complete browser approval or paste the authorization code (--code) below.'
    return {
      success: false,
      state: lastEval.state,
      pendingMode: lastEval.state === 'pending' ? pendingMode : undefined,
      output: [loginRes.output, lastStatusOutput].filter(Boolean).join('\n'),
      error: `${lastEval.reason || 'OAuth authorization is incomplete.'}${manualHint}`
    }
  }

  sendLog(
    win,
    '[Kling AI] Probing live MCP connectivity (`openclaw mcp doctor kling-ai --json --probe`)...'
  )
  const doctorRes = await runOpenClaw(
    win,
    ['mcp', 'doctor', 'kling-ai', '--json', '--probe'],
    45000
  )
  const combinedOutput = [loginRes.output, doctorRes.output].filter(Boolean).join('\n')
  const doctorJson = parseTrailingJson<McpDoctorJson>(doctorRes.stdout || doctorRes.output)
  const doctorServer = doctorJson?.servers?.find((s) => s.name === 'kling-ai')
  const blockingIssues =
    doctorServer?.issues?.filter((i) => i.level === 'error' || i.level === 'warning') ?? []

  if (doctorRes.exitCode !== 0 && shouldFallbackPassiveDoctor(doctorRes.output)) {
    const passiveDoctorRes = await runOpenClaw(
      win,
      ['mcp', 'doctor', 'kling-ai', '--json'],
      30000,
      {
        silent: true
      }
    )
    const passiveJson = parseTrailingJson<McpDoctorJson>(
      passiveDoctorRes.stdout || passiveDoctorRes.output
    )
    if (passiveDoctorRes.exitCode === 0 && isPassiveDoctorHealthy(passiveJson)) {
      const warning =
        'Live --probe skipped because OpenClaw Gateway owns OAuth tokens; configuration and authorized state verified.'
      sendLog(win, `[Kling AI] ${warning}`)
      return {
        success: true,
        state: 'unverifiable',
        warning,
        output: [combinedOutput, passiveDoctorRes.output].filter(Boolean).join('\n')
      }
    }
  }

  if (
    doctorRes.exitCode !== 0 ||
    doctorJson?.ok !== true ||
    !doctorServer ||
    !doctorServer.ok ||
    blockingIssues.length > 0
  ) {
    const issueSummary = blockingIssues
      .map((i) => i.message)
      .filter(Boolean)
      .join('; ')
    return {
      success: false,
      state: 'failed',
      output: combinedOutput,
      error: issueSummary || doctorRes.output || 'MCP doctor connectivity check failed'
    }
  }

  sendLog(win, `[Kling AI] OAuth authorized and live connectivity verified (${current.mcpUrl})!`)
  return {
    success: true,
    state: 'authorized',
    output: combinedOutput
  }
}
