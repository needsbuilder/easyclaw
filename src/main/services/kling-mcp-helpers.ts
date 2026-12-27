export type KlingMcpRegion = 'global' | 'cn'

export interface KlingMcpPreset {
  region: KlingMcpRegion
  pluginId: string
  packageName: string
  pluginSpec: string
  mcpName: string
  mcpUrl: string
  guideUrl: string
  consoleUrl: string
}

export interface KlingMcpStatus {
  installed: boolean
  region?: KlingMcpRegion
  mcpUrl?: string
  mcpAppsEnabled?: boolean
}

export interface KlingMcpSetupResult {
  success: boolean
  partialSuccess?: boolean
  warnings?: string[]
  region: KlingMcpRegion
  mcpUrl: string
  mcpAppsEnabled?: boolean
  error?: string
}

export type KlingMcpLoginState = 'authorized' | 'pending' | 'failed' | 'unverifiable'

export type KlingMcpPendingMode = 'callbackUrl' | 'authCode'

export interface KlingMcpLoginOptions {
  callbackUrl?: string
  authCode?: string
}

export interface KlingMcpLoginResult {
  success: boolean
  state?: KlingMcpLoginState
  pendingMode?: KlingMcpPendingMode
  warning?: string
  output: string
  error?: string
}

export interface KlingMcpCommandResult {
  exitCode: number
  stdout: string
  stderr: string
  output: string
}

export interface McpStatusServer {
  name?: string
  configured?: boolean
  enabled?: boolean
  ok?: boolean
  launch?: string
  authStatus?: {
    state?: string
    requiresAuthorization?: boolean
  }
}

export interface McpStatusJson {
  servers?: McpStatusServer[]
}

export interface McpDoctorIssue {
  level?: string
  message?: string
}

export interface McpDoctorServer {
  name?: string
  ok?: boolean
  issues?: McpDoctorIssue[]
}

export interface McpDoctorJson {
  ok?: boolean
  servers?: McpDoctorServer[]
}

export const KLING_MCP_PRESETS: Record<KlingMcpRegion, KlingMcpPreset> = {
  global: {
    region: 'global',
    pluginId: 'kling-ai-global',
    packageName: 'kling-ai-global-openclaw',
    pluginSpec: 'clawhub:@klingai-dev/kling-ai-global-openclaw',
    mcpName: 'kling-ai',
    mcpUrl: 'https://kling.ai/mcp/plugin',
    guideUrl: 'https://kling.ai/mcp/plugin',
    consoleUrl: 'https://app.klingai.com/global/dev/console'
  },
  cn: {
    region: 'cn',
    pluginId: 'kling-ai',
    packageName: 'kling-ai-openclaw',
    pluginSpec: 'clawhub:@klingai-dev/kling-ai-openclaw',
    mcpName: 'kling-ai',
    mcpUrl: 'https://klingai.com/mcp/plugin',
    guideUrl: 'https://klingai.com/mcp/plugin',
    consoleUrl: 'https://app.klingai.com/cn/dev/console'
  }
}

export const LOGIN_TIMEOUT_MS = 300000

const TRUSTED_AUTH_ORIGINS = new Set([
  'https://kling.ai',
  'https://klingai.com',
  'https://app.klingai.com',
  'https://open.klingai.com'
])

const SENSITIVE_OAUTH_PARAMS = new Set([
  'code',
  'state',
  'code_challenge',
  'code_verifier',
  'access_token',
  'refresh_token',
  'id_token',
  'client_secret',
  'client_assertion',
  'token'
])

const SENSITIVE_HASH_PARAM_RE =
  /([#?&])(code|state|code_challenge|code_verifier|access_token|refresh_token|id_token|client_secret|client_assertion|token)=([^&#]*)/gi

const SAFE_CROSS_REGION_CONTROL_KEYS = [
  'toolFilter',
  'include',
  'exclude',
  'approval',
  'autoApprove',
  'codex'
] as const

export const isValidKlingMcpRegion = (region: unknown): region is KlingMcpRegion =>
  region === 'global' || region === 'cn'

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\u001b(?:\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\[[0-9;?]*[ -/]*[@-~])/g

export const stripAnsi = (value: string): string => value.replace(ANSI_ESCAPE_RE, '')

export const safeOrigin = (urlLike?: string | null): string | null => {
  if (!urlLike) return null
  try {
    return new URL(urlLike).origin
  } catch {
    return null
  }
}

export const isTrustedAuthUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'https:' && TRUSTED_AUTH_ORIGINS.has(parsed.origin)
  } catch {
    return false
  }
}

export const isAuthorizedRendererUrl = (
  frameUrl: string,
  devRendererUrl?: string,
  packagedEntryUrl?: string
): boolean => {
  if (!frameUrl) return false
  if (devRendererUrl) {
    const frameOrigin = safeOrigin(frameUrl)
    const devOrigin = safeOrigin(devRendererUrl)
    return Boolean(frameOrigin && devOrigin && frameOrigin === devOrigin)
  }
  try {
    const parsed = new URL(frameUrl)
    if (parsed.protocol !== 'file:' || Boolean(parsed.hostname)) {
      return false
    }
    if (packagedEntryUrl) {
      const normalizedFrameHref = parsed.href.split('#')[0].split('?')[0]
      return normalizedFrameHref === packagedEntryUrl
    }
    return parsed.pathname.endsWith('.html')
  } catch {
    return false
  }
}

export const maskOAuthUrl = (rawUrl: string): string => {
  try {
    const parsed = new URL(rawUrl)
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_OAUTH_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, '***')
      }
    }
    if (parsed.hash) {
      parsed.hash = parsed.hash.replace(SENSITIVE_HASH_PARAM_RE, '$1$2=***')
    }
    return parsed.toString()
  } catch {
    return rawUrl
  }
}

export const sanitizeLogOutput = (rawText: string): string => {
  const cleaned = stripAnsi(rawText)
  return cleaned
    .replace(/https?:\/\/[^\s"'<>]+/gi, (url) => maskOAuthUrl(url))
    .replace(/(Authorization:\s*Bearer\s+)[^\s"']+/gi, '$1***')
}

export const extractAuthUrl = (line: string, expectUrlNext: boolean): string | null => {
  const cleanLine = stripAnsi(line)
  const match = cleanLine.match(/https?:\/\/[^\s"'<>]+/i)
  if (!match) return null
  const url = match[0]
  if (expectUrlNext || /\/authorize\b|oauth|client_id=|response_type=/i.test(url)) {
    return url
  }
  return null
}

export const parseTrailingJson = <T>(rawOutput: string): T | null => {
  const cleaned = stripAnsi(rawOutput).trim()
  let idx = cleaned.indexOf('{')
  while (idx !== -1) {
    try {
      return JSON.parse(cleaned.slice(idx)) as T
    } catch {
      idx = cleaned.indexOf('{', idx + 1)
    }
  }
  return null
}

export interface LineStreamAccumulator {
  push: (chunk: string, onLine: (line: string) => void) => void
  flush: (onLine: (line: string) => void) => void
}

export const createLineAccumulator = (): LineStreamAccumulator => {
  let buffer = ''
  return {
    push: (chunk: string, onLine: (line: string) => void): void => {
      buffer += chunk.replace(/\0/g, '')
      const parts = buffer.split(/\r?\n/)
      buffer = parts.pop() ?? ''
      for (const line of parts) {
        if (line.length > 0) onLine(line)
      }
    },
    flush: (onLine: (line: string) => void): void => {
      if (buffer.length > 0) {
        const line = buffer
        buffer = ''
        onLine(line)
      }
    }
  }
}

export const isLaunchMatchingEndpoint = (
  launch: string | undefined,
  configuredUrl: string
): boolean => {
  const launchOrigin = safeOrigin(launch)
  const targetOrigin = safeOrigin(configuredUrl)
  if (!launchOrigin || !targetOrigin || launchOrigin !== targetOrigin) return false
  try {
    const parsedLaunch = new URL(launch as string)
    const parsedTarget = new URL(configuredUrl)
    if (parsedLaunch.pathname && parsedLaunch.pathname !== '/') {
      return parsedLaunch.pathname.replace(/\/+$/, '') === parsedTarget.pathname.replace(/\/+$/, '')
    }
  } catch {
    return false
  }
  return true
}

export const evaluateMcpServerStatus = (
  statusServer: McpStatusServer | undefined,
  configuredUrl: string
): { state: KlingMcpLoginState; reason?: string } => {
  if (!statusServer || !statusServer.enabled) {
    return {
      state: 'failed',
      reason: `Kling AI MCP server is disabled or missing (enabled=${String(statusServer?.enabled)})`
    }
  }
  if (!isLaunchMatchingEndpoint(statusServer.launch, configuredUrl)) {
    return {
      state: 'failed',
      reason: `Kling AI MCP launch origin mismatch (launch=${statusServer.launch || 'unknown'}, expected=${configuredUrl})`
    }
  }
  const authState = (statusServer.authStatus?.state || '').toLowerCase()
  if (authState === 'authorized') {
    if (statusServer.ok === false) {
      return {
        state: 'failed',
        reason: 'Kling AI MCP server reported ok=false after authorization'
      }
    }
    return { state: 'authorized' }
  }
  if (
    authState === 'pending' ||
    authState === 'pending-authorization' ||
    authState === 'pending_authorization' ||
    authState === 'requires_authorization' ||
    authState === 'requires-authorization' ||
    authState === 'unauthorized' ||
    statusServer.authStatus?.requiresAuthorization === true
  ) {
    return {
      state: 'pending',
      reason: `Waiting for browser OAuth approval (state=${statusServer.authStatus?.state || 'pending'})`
    }
  }
  return {
    state: 'failed',
    reason: `OAuth authorization did not succeed (state=${statusServer.authStatus?.state || 'unknown'})`
  }
}

export const isPluginInstalledInConfig = (
  config: Record<string, unknown> | null,
  preset: KlingMcpPreset
): boolean => {
  if (!config) return false
  const plugins = config.plugins as Record<string, unknown> | undefined
  const entries = plugins?.entries as Record<string, unknown> | undefined
  const installs = plugins?.installs as
    | Record<string, Record<string, unknown> | undefined>
    | undefined

  if (entries && (entries[preset.pluginId] || entries[preset.pluginSpec])) {
    return true
  }
  if (installs && (installs[preset.pluginId] || installs[preset.pluginSpec])) {
    return true
  }
  if (installs) {
    for (const [key, item] of Object.entries(installs)) {
      if (key === preset.packageName) return true
      const spec = typeof item?.spec === 'string' ? item.spec : ''
      const sourcePath = typeof item?.sourcePath === 'string' ? item.sourcePath : ''
      if (spec.includes(preset.packageName) || sourcePath.includes(preset.packageName)) {
        return true
      }
    }
  }
  return false
}

export const isPluginInstalledFromList = (
  rawJsonOutput: string,
  preset: KlingMcpPreset
): boolean => {
  const parsed = parseTrailingJson<{
    plugins?: Array<{ id?: string; name?: string; source?: string }>
  }>(rawJsonOutput)
  if (!parsed?.plugins || !Array.isArray(parsed.plugins)) return false
  return parsed.plugins.some(
    (p) =>
      p.id === preset.pluginId ||
      p.name === preset.packageName ||
      (typeof p.source === 'string' && p.source.includes(preset.packageName))
  )
}

const isLoopbackHost = (hostname: string): boolean => {
  const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1'
}

const hasWhitespaceOrControlChars = (value: string): boolean => {
  if (/\s/.test(value)) return true
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export const validateOAuthCallbackUrl = (
  rawUrl: string
): { valid: boolean; normalized?: string; error?: string } => {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return { valid: false, error: 'Callback URL is required.' }
  }
  if (hasWhitespaceOrControlChars(trimmed)) {
    return { valid: false, error: 'Callback URL must not contain spaces or control characters.' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { valid: false, error: 'Invalid callback URL format.' }
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Callback URL must not contain embedded credentials.' }
  }
  if (parsed.protocol === 'http:') {
    if (!isLoopbackHost(parsed.hostname)) {
      return {
        valid: false,
        error: 'HTTP callback URLs are only allowed for localhost/127.0.0.1/::1 loopback redirects.'
      }
    }
  } else if (parsed.protocol !== 'https:' || !parsed.hostname) {
    return {
      valid: false,
      error: 'Callback URL must use https:// or an http://localhost loopback redirect.'
    }
  }
  const hasCode = Boolean(parsed.searchParams.get('code')?.trim())
  const hasError = Boolean(parsed.searchParams.get('error')?.trim())
  if (!hasCode && !hasError) {
    return {
      valid: false,
      error: 'Callback URL must include an OAuth "code" query parameter from the redirect.'
    }
  }
  return { valid: true, normalized: parsed.toString() }
}

export const validateOAuthAuthCode = (
  rawCode: string
): { valid: boolean; normalized?: string; error?: string } => {
  const trimmed = rawCode.trim()
  if (!trimmed) {
    return { valid: false, error: 'Authorization code is required.' }
  }
  if (hasWhitespaceOrControlChars(trimmed)) {
    return {
      valid: false,
      error: 'Authorization code must not contain spaces or control characters.'
    }
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    return {
      valid: false,
      error:
        'Paste only the authorization code here, or use the Callback URL (--callback-url) mode for full redirect URLs.'
    }
  }
  return { valid: true, normalized: trimmed }
}

export const buildMcpSetPayload = (
  existingServer: Record<string, unknown> | undefined,
  preset: KlingMcpPreset
): Record<string, unknown> => {
  const existingOrigin = safeOrigin(
    typeof existingServer?.url === 'string' ? existingServer.url : undefined
  )
  const targetOrigin = safeOrigin(preset.mcpUrl)
  const originChanged = !existingOrigin || !targetOrigin || existingOrigin !== targetOrigin

  let preservedConfig: Record<string, unknown> = {}
  const preservedHeaders: Record<string, unknown> = {}

  if (originChanged) {
    if (existingServer) {
      for (const key of SAFE_CROSS_REGION_CONTROL_KEYS) {
        if (existingServer[key] !== undefined) {
          preservedConfig[key] = existingServer[key]
        }
      }
      const existingOauth = existingServer.oauth
      if (
        existingOauth &&
        typeof existingOauth === 'object' &&
        !Array.isArray(existingOauth) &&
        typeof (existingOauth as Record<string, unknown>).identity === 'string'
      ) {
        preservedConfig.oauth = {
          identity: (existingOauth as Record<string, unknown>).identity
        }
      }
    }
  } else {
    preservedConfig = { ...(existingServer ?? {}) }
    delete preservedConfig.timeoutMs

    const rawHeaders = existingServer?.headers
    const existingHeaders =
      rawHeaders && typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)
        ? (rawHeaders as Record<string, unknown>)
        : {}

    for (const [key, value] of Object.entries(existingHeaders)) {
      if (key.toLowerCase() === 'x-kling-integration') continue
      preservedHeaders[key] = value
    }
  }

  return {
    ...preservedConfig,
    url: preset.mcpUrl,
    transport: 'streamable-http',
    auth: 'oauth',
    enabled: true,
    headers: {
      ...preservedHeaders,
      'X-Kling-Integration': 'Plugin-OpenClaw'
    },
    connectionTimeoutMs: 30000,
    requestTimeoutMs: 60000
  }
}

export const buildMcpLoginArgs = (options?: KlingMcpLoginOptions): string[] => {
  const args = ['mcp', 'login', 'kling-ai']
  const callbackUrl = options?.callbackUrl?.trim()
  const authCode = options?.authCode?.trim()
  if (callbackUrl && authCode) {
    throw new Error('Specify either callbackUrl or authCode, not both')
  }
  if (callbackUrl) {
    args.push('--callback-url', callbackUrl)
  } else if (authCode) {
    args.push('--code', authCode)
  }
  return args
}

export const shouldFallbackPassiveDoctor = (probeOutput: string): boolean => {
  if (!probeOutput) return false
  if (/\b50[0-9]\b|bad gateway|probe failed/i.test(probeOutput)) {
    return false
  }
  return (
    /gateway/i.test(probeOutput) &&
    /--probe/i.test(probeOutput) &&
    /(?:cannot|stopped|stop the gateway|owns|while gateway is running|offline)/i.test(probeOutput)
  )
}

export const isPassiveDoctorHealthy = (passiveJson: McpDoctorJson | null): boolean => {
  if (!passiveJson || passiveJson.ok !== true) return false
  const server = passiveJson.servers?.find((s) => s.name === 'kling-ai')
  if (!server || server.ok !== true) return false
  const issues = server.issues ?? []
  return !issues.some((i) => {
    const level = (i.level || '').toLowerCase()
    const msg = i.message || ''
    return (
      level === 'error' ||
      level === 'warning' ||
      /unauth|not authorized|auth required|502|failed/i.test(msg)
    )
  })
}
