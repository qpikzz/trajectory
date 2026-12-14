import type { MouseEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { Icon, type IconName } from '../ui/Icon'
import { sectionActive } from './section-active'

const destinations = [
  ['/', 'home', 'app.sections.home'],
  ['/schedule', 'plan', 'app.sections.schedule'],
  ['/subjects', 'subjects', 'app.nav.subjects'],
  ['/chat', 'chat', 'app.sections.chat'],
  ['/storage', 'folder', 'app.sections.storage'],
] as const satisfies ReadonlyArray<readonly [string, IconName, string]>

export function RouteDock({ path, onNavigate }: { path: string; onNavigate: (next: string) => boolean }) {
  const { t } = useI18n()
  function visit(event: MouseEvent<HTMLAnchorElement>, next: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onNavigate(next)
  }
  return (
    <nav className="studio-dock" aria-label={t('app.studio.dock')}>
      {destinations.map(([next, icon, key]) => {
        const current = sectionActive(next, path)
        const name = t(key)
        return (
          <a key={next} className="focus-ring studio-dock-link" href={next}
            onClick={(event) => visit(event, next)} aria-current={current ? 'page' : undefined}
            aria-label={t('app.studio.open', { name })}>
            <Icon name={icon} size={20} /><span>{name}</span>
          </a>
        )
      })}
    </nav>
  )
}
