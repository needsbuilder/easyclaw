import assert from 'node:assert/strict'
import test from 'node:test'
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
  maskOAuthUrl,
  parseTrailingJson,
  sanitizeLogOutput,
  shouldFallbackPassiveDoctor,
  stripAnsi,
  validateOAuthAuthCode,
  validateOAuthCallbackUrl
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
    'HTTPS://kling.ai/auth/authorize?client_id=pub&state=s3cret&code=c0de&id_token=idt_secret&code_challenge=ch4lleng3#id_token=frag_idt&access_token=frag_tok'
  const masked = maskOAuthUrl(rawUrl)
  assert.match(masked, /client_id=pub/)
  assert.match(masked, /state=\*\*\*/)
  assert.match(masked, /code=\*\*\*/)
  assert.match(masked, /id_token=\*\*\*/)
  assert.match(masked, /code_challenge=\*\*\*/)
  assert.doesNotMatch(masked, /idt_secret|frag_idt|frag_tok/)

  const sanitizedLog = sanitizeLogOutput(`Open URL: ${rawUrl}`)
  assert.doesNotMatch(sanitizedLog, /s3cret|c0de|ch4lleng3|idt_secret|frag_idt|frag_tok/)
  assert.match(sanitizedLog, /state=\*\*\*/)
  assert.match(sanitizedLog, /#id_token=\*\*\*&access_token=\*\*\*/)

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

test('buildMcpSetPayload uses explicit allowlist, preserves oauth.identity policy on origin change, and drops credentials/TLS overrides', () => {
  const mergedCrossRegion = buildMcpSetPayload(
    {
      url: 'https://kling.ai/mcp/plugin',
      toolFilter: { include: ['text_to_image'], exclude: ['element_delete'] },
      approval: 'prompt',
      codex: { defaultToolsApprovalMode: 'auto' },
      token: 'stale-token',
      oauth: {
        identity: 'per-requester',
        accessToken: 'stale-access',
        refreshToken: 'stale-refresh',
        clientSecret: 'stale-secret'
      },
      clientCert: '-----BEGIN CERTIFICATE-----',
      clientKey: '-----BEGIN PRIVATE KEY-----',
      sslVerify: false,
      timeoutMs: 60000,
      headers: {
        'Ocp-Apim-Subscription-Key': 'sub-key',
        'X-App-Key': 'app-key',
        'X-Signature': 'sig-value',
        Cookie: 'session=secret',
        'X-Api-Key': 'global-key',
        Authorization: 'Bearer secret-bearer',
        'X-Custom-Untrusted': 'drop-across-origins'
      }
    },
    KLING_MCP_PRESETS.cn
  )
  assert.equal(mergedCrossRegion.url, 'https://klingai.com/mcp/plugin')
  assert.deepEqual(mergedCrossRegion.toolFilter, {
    include: ['text_to_image'],
    exclude: ['element_delete']
  })
  assert.equal(mergedCrossRegion.approval, 'prompt')
  assert.deepEqual(mergedCrossRegion.codex, { defaultToolsApprovalMode: 'auto' })
  assert.deepEqual(mergedCrossRegion.oauth, { identity: 'per-requester' })
  assert.equal('token' in mergedCrossRegion, false)
  assert.equal('clientCert' in mergedCrossRegion, false)
  assert.equal('clientKey' in mergedCrossRegion, false)
  assert.equal('sslVerify' in mergedCrossRegion, false)
  assert.equal(mergedCrossRegion.requestTimeoutMs, 60000)
  assert.equal('timeoutMs' in mergedCrossRegion, false)
  assert.deepEqual(mergedCrossRegion.headers, {
    'X-Kling-Integration': 'Plugin-OpenClaw'
  })

  const mergedSameRegion = buildMcpSetPayload(
    {
      url: 'https://kling.ai/mcp/plugin',
      toolFilter: { include: ['text_to_image'] },
      oauth: { identity: 'per-requester', accessToken: 'keep-same-origin' },
      headers: { 'X-Custom': '1', 'x-kling-integration': 'Old' }
    },
    KLING_MCP_PRESETS.global
  )
  assert.equal(mergedSameRegion.url, 'https://kling.ai/mcp/plugin')
  assert.deepEqual(mergedSameRegion.oauth, {
    identity: 'per-requester',
    accessToken: 'keep-same-origin'
  })
  assert.deepEqual(mergedSameRegion.headers, {
    'X-Custom': '1',
    'X-Kling-Integration': 'Plugin-OpenClaw'
  })
})

test('validateOAuthCallbackUrl, validateOAuthAuthCode, and buildMcpLoginArgs enforce separation and safety', () => {
  assert.equal(
    validateOAuthCallbackUrl('http://127.0.0.1:4321/callback?code=abc&state=123').valid,
    true
  )
  assert.equal(validateOAuthCallbackUrl('https://app.klingai.com/callback?code=abc').valid, true)
  assert.equal(validateOAuthCallbackUrl('http://evil.example/callback?code=abc').valid, false)
  assert.equal(validateOAuthCallbackUrl('http://127.0.0.1:4321/callback').valid, false)
  assert.equal(validateOAuthCallbackUrl('javascript:alert(1)').valid, false)

  assert.equal(validateOAuthAuthCode('offline_code_123').valid, true)
  assert.equal(validateOAuthAuthCode('http://127.0.0.1:4321/callback?code=abc').valid, false)
  assert.equal(validateOAuthAuthCode('code with spaces').valid, false)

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
  assert.throws(() =>
    buildMcpLoginArgs({
      callbackUrl: 'http://127.0.0.1:4321/callback?code=abc',
      authCode: 'offline_code'
    })
  )
})

test('isAuthorizedRendererUrl enforces dev origin or packaged file entry URL', () => {
  assert.equal(
    isAuthorizedRendererUrl('http://localhost:5173/#/dashboard', 'http://localhost:5173'),
    true
  )
  assert.equal(isAuthorizedRendererUrl('https://evil.example/', 'http://localhost:5173'), false)
  assert.equal(
    isAuthorizedRendererUrl(
      'file:///Applications/EasyClaw.app/Contents/Resources/app.asar/out/renderer/index.html',
      undefined,
      'file:///Applications/EasyClaw.app/Contents/Resources/app.asar/out/renderer/index.html'
    ),
    true
  )
  assert.equal(
    isAuthorizedRendererUrl(
      'file:///tmp/evil.html',
      undefined,
      'file:///Applications/EasyClaw.app/Contents/Resources/app.asar/out/renderer/index.html'
    ),
    false
  )
  assert.equal(isAuthorizedRendererUrl('https://evil.example/'), false)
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
