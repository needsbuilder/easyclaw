import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildMcpLoginArgs,
  buildMcpSetPayload,
  createLineAccumulator,
  evaluateMcpServerStatus,
  extractAuthUrl,
  isLaunchMatchingEndpoint,
  isPassiveDoctorHealthy,
  isPluginInstalledFromList,
  isPluginInstalledInConfig,
  isTrustedAuthUrl,
  isValidKlingMcpRegion,
  KLING_MCP_PRESETS,
  maskOAuthUrl,
  parseTrailingJson,
  sanitizeLogOutput,
  shouldFallbackPassiveDoctor,
  stripAnsi
} from '../src/main/services/kling-mcp-helpers.ts'

test('stripAnsi and parseTrailingJson tolerate ANSI codes and split JSON chunks', () => {
  const ansi =
    '\u001b[32mStarting check...\u001b[0m\n{"ok":true,"servers":[{"name":"kling-ai","ok":true}]}'
  assert.equal(stripAnsi('\u001b[36mhello\u001b[0m'), 'hello')
  const parsed = parseTrailingJson(ansi)
  assert.deepEqual(parsed, { ok: true, servers: [{ name: 'kling-ai', ok: true }] })
})

test('createLineAccumulator preserves URLs split across arbitrary chunks', () => {
  const acc = createLineAccumulator()
  const lines = []
  acc.push('Open this url to authorize:\nhttps://kling.ai/auth/authorize?client_id=abc', (l) =>
    lines.push(l)
  )
  acc.push('&state=secret_state&code_challenge=xyz\n', (l) => lines.push(l))
  acc.flush((l) => lines.push(l))
  assert.deepEqual(lines, [
    'Open this url to authorize:',
    'https://kling.ai/auth/authorize?client_id=abc&state=secret_state&code_challenge=xyz'
  ])
})

test('isLaunchMatchingEndpoint compares HTTP origin for origin-only launch output', () => {
  assert.equal(isLaunchMatchingEndpoint('https://kling.ai', 'https://kling.ai/mcp/plugin'), true)
  assert.equal(
    isLaunchMatchingEndpoint('https://klingai.com', 'https://klingai.com/mcp/plugin'),
    true
  )
  assert.equal(
    isLaunchMatchingEndpoint('https://kling.ai', 'https://klingai.com/mcp/plugin'),
    false
  )
  assert.equal(
    isLaunchMatchingEndpoint('https://kling.ai/mcp/other', 'https://kling.ai/mcp/plugin'),
    false
  )
})

test('evaluateMcpServerStatus handles authorized, pending-authorization, and failed states', () => {
  assert.deepEqual(
    evaluateMcpServerStatus(
      {
        name: 'kling-ai',
        enabled: true,
        ok: true,
        launch: 'https://kling.ai',
        authStatus: { state: 'authorized' }
      },
      'https://kling.ai/mcp/plugin'
    ),
    { state: 'authorized' }
  )
  assert.equal(
    evaluateMcpServerStatus(
      {
        name: 'kling-ai',
        enabled: true,
        ok: false,
        launch: 'https://kling.ai',
        authStatus: { state: 'pending-authorization', requiresAuthorization: false }
      },
      'https://kling.ai/mcp/plugin'
    ).state,
    'pending'
  )
  assert.equal(
    evaluateMcpServerStatus(
      {
        name: 'kling-ai',
        enabled: false,
        ok: false,
        launch: 'https://kling.ai',
        authStatus: { state: 'authorized' }
      },
      'https://kling.ai/mcp/plugin'
    ).state,
    'failed'
  )
})

test('auth URL sanitization masks sensitive OAuth query params across logs', () => {
  assert.equal(isTrustedAuthUrl('https://kling.ai/auth/authorize?state=abc'), true)
  assert.equal(isTrustedAuthUrl('http://kling.ai/auth/authorize'), false)
  assert.equal(isTrustedAuthUrl('https://evil.example/auth/authorize'), false)

  const rawUrl =
    'https://kling.ai/auth/authorize?client_id=pub&state=s3cret&code=c0de&code_challenge=ch4lleng3'
  const masked = maskOAuthUrl(rawUrl)
  assert.match(masked, /client_id=pub/)
  assert.match(masked, /state=\*\*\*/)
  assert.match(masked, /code=\*\*\*/)
  assert.match(masked, /code_challenge=\*\*\*/)

  const sanitizedLog = sanitizeLogOutput(`Open URL: ${rawUrl}`)
  assert.doesNotMatch(sanitizedLog, /s3cret|c0de|ch4lleng3/)
  assert.match(sanitizedLog, /state=\*\*\*/)

  assert.equal(extractAuthUrl(`Authorize here: ${rawUrl}`, false), rawUrl)
  assert.equal(isValidKlingMcpRegion('global'), true)
  assert.equal(isValidKlingMcpRegion('cn'), true)
  assert.equal(isValidKlingMcpRegion('eu'), false)
})

test('KLING_MCP_PRESETS uses publisher-qualified ClawHub specs and detects installed plugins', () => {
  assert.equal(KLING_MCP_PRESETS.global.pluginSpec, 'clawhub:@klingai-dev/kling-ai-global-openclaw')
  assert.equal(KLING_MCP_PRESETS.cn.pluginSpec, 'clawhub:@klingai-dev/kling-ai-openclaw')

  assert.equal(
    isPluginInstalledInConfig(
      { plugins: { entries: { 'kling-ai-global': { enabled: true } } } },
      KLING_MCP_PRESETS.global
    ),
    true
  )
  assert.equal(
    isPluginInstalledInConfig(
      { plugins: { entries: { 'kling-ai-global': { enabled: true } } } },
      KLING_MCP_PRESETS.cn
    ),
    false
  )
  assert.equal(
    isPluginInstalledFromList(
      JSON.stringify({ plugins: [{ id: 'kling-ai', name: 'kling-ai-openclaw' }] }),
      KLING_MCP_PRESETS.cn
    ),
    true
  )
})

test('buildMcpSetPayload preserves security flags and sets requestTimeoutMs', () => {
  const merged = buildMcpSetPayload(
    {
      url: 'https://kling.ai/mcp/plugin',
      include: ['text_to_image'],
      approval: 'prompt',
      timeoutMs: 60000,
      headers: { 'X-Custom': '1' }
    },
    KLING_MCP_PRESETS.cn
  )
  assert.equal(merged.url, 'https://klingai.com/mcp/plugin')
  assert.deepEqual(merged.include, ['text_to_image'])
  assert.equal(merged.approval, 'prompt')
  assert.equal(merged.requestTimeoutMs, 60000)
  assert.equal('timeoutMs' in merged, false)
  assert.deepEqual(merged.headers, {
    'X-Custom': '1',
    'X-Kling-Integration': 'Plugin-OpenClaw'
  })
})

test('buildMcpLoginArgs supports --callback-url and --code cleanly', () => {
  assert.deepEqual(
    buildMcpLoginArgs({ callbackUrl: 'http://127.0.0.1:4321/callback?code=abc&state=123' }),
    [
      'mcp',
      'login',
      'kling-ai',
      '--callback-url',
      'http://127.0.0.1:4321/callback?code=abc&state=123'
    ]
  )
  assert.deepEqual(buildMcpLoginArgs({ authCode: 'offline_code' }), [
    'mcp',
    'login',
    'kling-ai',
    '--code',
    'offline_code'
  ])
})

test('doctor fallback rejects 502 probe failures and unauthenticated warnings', () => {
  assert.equal(shouldFallbackPassiveDoctor('Error: Gateway probe failed: 502 Bad Gateway'), false)
  assert.equal(
    shouldFallbackPassiveDoctor('Cannot run --probe while Gateway owns OAuth tokens'),
    true
  )
  assert.equal(
    isPassiveDoctorHealthy({
      ok: true,
      servers: [
        {
          name: 'kling-ai',
          ok: true,
          issues: [{ level: 'warning', message: 'Server is unauthenticated' }]
        }
      ]
    }),
    false
  )
  assert.equal(
    isPassiveDoctorHealthy({
      ok: true,
      servers: [{ name: 'kling-ai', ok: true, issues: [] }]
    }),
    true
  )
})
