import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import klingLogo from '../assets/kling-logo.png'
import { useInstallLogs } from '../hooks/useIpc'
import Button from './Button'
import LogViewer from './LogViewer'

type KlingMcpRegion = 'global' | 'cn'
type KlingMcpPendingMode = 'callbackUrl' | 'authCode'

interface KlingMcpStatus {
  installed: boolean
  region?: KlingMcpRegion
  mcpUrl?: string
  mcpAppsEnabled?: boolean
}

const PRESETS: Record<
  KlingMcpRegion,
  {
    pluginSpec: string
    mcpUrl: string
    guideUrl: string
    consoleUrl: string
  }
> = {
  global: {
    pluginSpec: 'clawhub:@klingai-dev/kling-ai-global-openclaw',
    mcpUrl: 'https://kling.ai/mcp/plugin',
    guideUrl: 'https://kling.ai/mcp/plugin',
    consoleUrl: 'https://app.klingai.com/global/dev/console'
  },
  cn: {
    pluginSpec: 'clawhub:@klingai-dev/kling-ai-openclaw',
    mcpUrl: 'https://klingai.com/mcp/plugin',
    guideUrl: 'https://klingai.com/mcp/plugin',
    consoleUrl: 'https://app.klingai.com/cn/dev/console'
  }
}

export default function KlingMcpModal({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { t } = useTranslation('management')
  const { logs, clearLogs } = useInstallLogs()

  const [region, setRegion] = useState<KlingMcpRegion>('global')
  const [status, setStatus] = useState<KlingMcpStatus | null>(null)
  const [phase, setPhase] = useState<
    'idle' | 'configuring' | 'configured' | 'partial' | 'pending' | 'loggingIn' | 'ready' | 'error'
  >('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [warningMsg, setWarningMsg] = useState<string | null>(null)
  const [pendingMode, setPendingMode] = useState<KlingMcpPendingMode>('callbackUrl')
  const [pendingInput, setPendingInput] = useState('')
  const [pendingInputError, setPendingInputError] = useState<string | null>(null)

  useEffect(() => {
    window.electronAPI.klingMcp
      .status()
      .then((res) => {
        setStatus(res)
        if (res.region) {
          setRegion(res.region)
        }
        if (res.installed) {
          setPhase('configured')
        }
      })
      .catch(() => {})
  }, [])

  const preset = PRESETS[region]
  const busy = phase === 'configuring' || phase === 'loggingIn'
  const configuredMatchesSelection = Boolean(
    status?.installed && status.region === region && status.mcpUrl === preset.mcpUrl
  )

  const handleSetup = async (): Promise<void> => {
    clearLogs()
    setErrorMsg(null)
    setWarningMsg(null)
    setPendingInput('')
    setPendingInputError(null)
    setPhase('configuring')
    try {
      const res = await window.electronAPI.klingMcp.setup(region)
      if (res.success) {
        setStatus({
          installed: true,
          region: res.region,
          mcpUrl: res.mcpUrl,
          mcpAppsEnabled: res.mcpAppsEnabled
        })
        if (res.partialSuccess && res.warnings?.length) {
          setWarningMsg(res.warnings.join(' '))
          setPhase('partial')
        } else {
          setPhase('configured')
        }
      } else {
        setErrorMsg(res.error || t('klingMcp.setupFailed'))
        setPhase('error')
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
      setPhase('error')
    }
  }

  const validatePendingInput = (mode: KlingMcpPendingMode, rawValue: string): string | null => {
    const trimmed = rawValue.trim()
    if (!trimmed) {
      return mode === 'callbackUrl'
        ? t('klingMcp.callbackUrlRequired')
        : t('klingMcp.authCodeRequired')
    }
    if (mode === 'callbackUrl') {
      try {
        const parsed = new URL(trimmed)
        const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
        const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1'
        const validScheme =
          parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLoopback)
        if (!validScheme || parsed.username || parsed.password) {
          return t('klingMcp.callbackUrlInvalid')
        }
        if (!parsed.searchParams.get('code')?.trim() && !parsed.searchParams.get('error')?.trim()) {
          return t('klingMcp.callbackUrlInvalid')
        }
      } catch {
        return t('klingMcp.callbackUrlInvalid')
      }
    } else {
      const hasCtrlOrSpace =
        /\s/.test(trimmed) ||
        Array.from(trimmed).some((ch) => {
          const code = ch.charCodeAt(0)
          return code <= 0x1f || code === 0x7f
        })
      if (hasCtrlOrSpace || /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
        return t('klingMcp.authCodeInvalid')
      }
    }
    return null
  }

  const handleLogin = async (overrideOptions?: {
    callbackUrl?: string
    authCode?: string
  }): Promise<void> => {
    clearLogs()
    setErrorMsg(null)
    setWarningMsg(null)
    setPendingInputError(null)
    setPhase('loggingIn')
    try {
      const res = await window.electronAPI.klingMcp.login(region, overrideOptions)
      if (res.success) {
        setPendingInput('')
        if (res.warning) {
          setWarningMsg(res.warning)
        }
        setPhase(res.warning || res.state === 'unverifiable' ? 'partial' : 'ready')
      } else if (res.state === 'pending') {
        setPendingMode(res.pendingMode ?? 'callbackUrl')
        setWarningMsg(res.error || t('klingMcp.pendingHint'))
        setPhase('pending')
      } else {
        setErrorMsg(res.error || t('klingMcp.loginFailed'))
        setPhase('error')
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
      setPhase('error')
    }
  }

  const handleSubmitPending = async (): Promise<void> => {
    const validationError = validatePendingInput(pendingMode, pendingInput)
    if (validationError) {
      setPendingInputError(validationError)
      return
    }
    const value = pendingInput.trim()
    await handleLogin(pendingMode === 'callbackUrl' ? { callbackUrl: value } : { authCode: value })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="glass-card w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={klingLogo}
              alt="Kling AI"
              className="w-8 h-8 rounded-lg object-contain border border-white/10"
            />
            <div>
              <h3 className="text-base font-black">{t('klingMcp.title')}</h3>
              <p className="text-[11px] text-text-muted">{t('klingMcp.subtitle')}</p>
            </div>
          </div>
          {status?.installed && status.region && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-success/15 text-success border border-success/25">
              {status.region === 'cn' ? t('klingMcp.regionCn') : t('klingMcp.regionGlobal')}
            </span>
          )}
        </div>

        <div className="glass-card !rounded-xl p-3 space-y-1.5 border border-primary/20 bg-primary/5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-primary/20 text-primary">
              Kling 4.5 Preview
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-white/5 text-text-muted">
              kling-video-v4_5_preview
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-white/5 text-text-muted">
              draft_to_final_video
            </span>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/5 text-text-muted">
              Image 4.0
            </span>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/5 text-text-muted">
              Audio 1.0
            </span>
          </div>
          <p className="text-[11px] text-text-muted leading-relaxed">{t('klingMcp.highlights')}</p>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-text-muted block">
            {t('klingMcp.selectRegion')}
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(['global', 'cn'] as const).map((key) => {
              const selected = region === key
              return (
                <button
                  key={key}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRegion(key)
                    setErrorMsg(null)
                    setWarningMsg(null)
                    setPendingInput('')
                    setPendingInputError(null)
                    if (
                      phase === 'ready' ||
                      phase === 'error' ||
                      phase === 'partial' ||
                      phase === 'pending'
                    ) {
                      setPhase(status?.installed ? 'configured' : 'idle')
                    }
                  }}
                  className={`glass-card !rounded-xl p-3 text-left transition-all cursor-pointer disabled:opacity-50 ${
                    selected
                      ? 'border-primary/60 bg-primary/10'
                      : 'hover:border-white/20 bg-white/[0.02]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">
                      {key === 'global' ? t('klingMcp.regionGlobal') : t('klingMcp.regionCn')}
                    </span>
                    <span
                      className={`w-2 h-2 rounded-full ${selected ? 'bg-primary' : 'bg-white/20'}`}
                    />
                  </div>
                  <p className="text-[10px] font-mono text-text-muted mt-1 truncate">
                    {PRESETS[key].mcpUrl}
                  </p>
                  <p className="text-[10px] font-mono text-text-muted/70 truncate">
                    {PRESETS[key].pluginSpec}
                  </p>
                </button>
              )
            })}
          </div>
        </div>

        <div className="glass-card !rounded-xl p-3 font-mono text-[10px] text-text-muted space-y-1 bg-black/20">
          <div className="truncate">
            <span className="text-primary/70 mr-1">$</span>
            openclaw plugins install --accept-capabilities {preset.pluginSpec}
          </div>
          <div className="truncate">
            <span className="text-primary/70 mr-1">$</span>
            openclaw mcp add kling-ai --url {preset.mcpUrl} --transport streamable-http --auth oauth
          </div>
        </div>

        {(busy || logs.length > 0) && <LogViewer lines={logs} />}

        {status?.installed && !configuredMatchesSelection && (
          <p className="text-xs text-warning font-medium">{t('klingMcp.regionMismatchHint')}</p>
        )}

        {phase === 'configured' && configuredMatchesSelection && (
          <p className="text-xs text-success font-medium">{t('klingMcp.configuredHint')}</p>
        )}

        {phase === 'partial' && warningMsg && (
          <p className="text-xs text-warning break-words">
            {t('klingMcp.partialHint', { warning: warningMsg })}
          </p>
        )}

        {phase === 'pending' && (
          <div className="glass-card !rounded-xl p-3 space-y-2 border border-warning/40 bg-warning/5">
            <p className="text-xs text-warning font-medium break-words">
              {warningMsg || t('klingMcp.pendingHint')}
            </p>
            <div className="flex items-center gap-1.5 text-[10px]">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingMode('callbackUrl')
                  setPendingInputError(null)
                }}
                className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                  pendingMode === 'callbackUrl'
                    ? 'bg-primary/20 text-primary border border-primary/40'
                    : 'bg-white/5 text-text-muted border border-white/10'
                }`}
              >
                {t('klingMcp.callbackMode')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingMode('authCode')
                  setPendingInputError(null)
                }}
                className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                  pendingMode === 'authCode'
                    ? 'bg-primary/20 text-primary border border-primary/40'
                    : 'bg-white/5 text-text-muted border border-white/10'
                }`}
              >
                {t('klingMcp.authCodeMode')}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={pendingInput}
                disabled={busy}
                onChange={(e) => {
                  setPendingInput(e.target.value)
                  if (pendingInputError) setPendingInputError(null)
                }}
                placeholder={
                  pendingMode === 'callbackUrl'
                    ? t('klingMcp.callbackUrlPlaceholder')
                    : t('klingMcp.authCodePlaceholder')
                }
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/15 text-xs font-mono text-text focus:outline-none focus:border-primary/60"
              />
              <Button
                variant="primary"
                size="sm"
                loading={busy}
                disabled={busy || !configuredMatchesSelection}
                onClick={() => void handleSubmitPending()}
              >
                {t('klingMcp.submitCallback')}
              </Button>
            </div>
            {pendingInputError && (
              <p className="text-[11px] text-error break-words">{pendingInputError}</p>
            )}
          </div>
        )}

        {phase === 'ready' && configuredMatchesSelection && (
          <p className="text-xs text-success font-medium">{t('klingMcp.readyHint')}</p>
        )}

        {warningMsg && phase !== 'partial' && phase !== 'pending' && (
          <p className="text-xs text-warning break-words">
            {t('klingMcp.partialHint', { warning: warningMsg })}
          </p>
        )}

        {phase === 'error' && errorMsg && (
          <p className="text-xs text-error break-words">{errorMsg}</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-3 text-[11px]">
            <a
              href={preset.guideUrl}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              {t('klingMcp.guideLink')}
            </a>
            <a
              href={preset.consoleUrl}
              target="_blank"
              rel="noreferrer"
              className="text-text-muted hover:text-text hover:underline"
            >
              {t('klingMcp.consoleLink')}
            </a>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
              {t('modal.close')}
            </Button>
            <Button
              variant={configuredMatchesSelection ? 'secondary' : 'primary'}
              size="sm"
              loading={phase === 'configuring'}
              disabled={busy}
              onClick={handleSetup}
            >
              {status?.installed ? t('klingMcp.reconfigure') : t('klingMcp.configure')}
            </Button>
            <Button
              variant={configuredMatchesSelection ? 'primary' : 'secondary'}
              size="sm"
              loading={phase === 'loggingIn'}
              disabled={busy || !configuredMatchesSelection}
              onClick={() => void handleLogin()}
            >
              {t('klingMcp.oauthLogin')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
