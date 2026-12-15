import { useEffect, useState } from 'react'
import { useTheme } from '../../theme'
import { Button, Icon, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { makePoster, type PosterStats, type PosterTheme } from './poster'

export function ShareReport({ stats, close }: { stats: PosterStats; close: () => void }) {
  const { t } = useI18n()
  const { mode } = useTheme()
  const [theme, setTheme] = useState<PosterTheme>(() => mode === 'system'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    : mode)
  return <Modal open onClose={close} title={t('dashboard.share.title')} className="poster-modal">
    <div role="group" aria-label={t('common.labels.theme')} className="poster-themes">
      {(['light', 'dark'] as const).map(item =>
        <button key={item} type="button" className="focus-ring" aria-pressed={theme === item}
          onClick={() => setTheme(item)}>
          <Icon name={item === 'dark' ? 'moon' : 'sun'} size={16} />{t('common.labels.' + item)}
        </button>)}
    </div>
    <Preview key={theme} theme={theme} stats={stats} />
  </Modal>
}

function Preview({ stats, theme }: { stats: PosterStats; theme: PosterTheme }) {
  const { t } = useI18n()
  const [poster, setPoster] = useState<{ file: File; url: string }>()
  const [failed, setFailed] = useState(false)
  const [shareError, setShareError] = useState(false)
  useEffect(() => {
    let disposed = false
    let url = ''
    void makePoster(stats, t, theme).then(blob => {
      if (disposed) return
      url = URL.createObjectURL(blob)
      setPoster({ url, file: new File([blob], 'trajectory.png', { type: 'image/png' }) })
    }).catch(() => { if (!disposed) setFailed(true) })
    return () => {
      disposed = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [stats, t, theme])

  async function send(file: File) {
    try {
      await navigator.share({ files: [file] })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setShareError(true)
    }
  }
  return <>
    {poster ? <>
      <img className="poster-preview" src={poster.url}
        alt={['@' + stats.username, t('dashboard.share.intro'), t('dashboard.share.mentor'),
          stats.streak ? stats.streak + ' ' + t('dashboard.share.days', { count: stats.streak }) : '',
          stats.period, stats.duration, t('dashboard.report.done'), stats.tasks, 'github.com/qpikzz/trajectory'].join(' ')} />
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <a className="poster-download focus-ring" href={poster.url} download={poster.file.name}>
          {t('dashboard.share.save')}
        </a>
        {navigator.canShare?.({ files: [poster.file] }) &&
          <Button leadingIcon={<Icon name="send" size={16} />} onClick={() => void send(poster.file)}>{t('dashboard.share.action')}</Button>}
      </div>
      {shareError && <p role="alert">{t('dashboard.share.fallback')}</p>}
    </> : <p role="status">{t(failed ? 'dashboard.share.error' : 'common.states.loading')}</p>}
  </>
}
