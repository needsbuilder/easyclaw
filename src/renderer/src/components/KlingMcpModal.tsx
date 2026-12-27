import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import klingLogo from '../assets/kling-logo.png'
import { useInstallLogs } from '../hooks/useIpc'
import Button from './Button'
import LogViewer from './LogViewer'

type KlingMcpRegion = 'global' | 'cn'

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
    'idle' | 'configuring' | 'configured' | 'partial' | 'loggingIn' | 'ready' | 'error'
  >('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [warningMsg, setWarningMsg] = useState<string | null>(null)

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

  const handleLogin = async (): Promise<void> => {
    clearLogs()
    setErrorMsg(null)
    setWarningMsg(null)
    setPhase('loggingIn')
    try {
      const res = await window.electronAPI.klingMcp.login(region)
      if (res.success) {
        if (res.warning) {
          setWarningMsg(res.warning)
        }
        setPhase(res.warning || res.state === 'unverifiable' ? 'partial' : 'ready')
      } else {
        setErrorMsg(res.error || t('klingMcp.loginFailed'))
        setPhase('error')
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
      setPhase('error')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="glass-card w-full max-w-lg mx-4 p-6 space-y-4">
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
                    if (phase === 'ready' || phase === 'error' || phase === 'partial') {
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

        {phase === 'ready' && configuredMatchesSelection && (
          <p className="text-xs text-success font-medium">{t('klingMcp.readyHint')}</p>
        )}

        {warningMsg && phase !== 'partial' && (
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
              onClick={handleLogin}
            >
              {t('klingMcp.oauthLogin')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
