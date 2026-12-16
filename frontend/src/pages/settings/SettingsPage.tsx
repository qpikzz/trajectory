import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { PlanBadge } from '../../components/app/PlanBadge'
import { Button, Icon, ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import { getMyPlan } from '../billing/api'
import { getStorageQuota } from '../storage/api'
import { ExportDialog } from '../storage/ExportDialog'
import { formatBytes, formatDate } from '../storage/format'
import { Account, Security } from './Account'
import { useResource } from './api'
import { DeleteAccount } from './Deletion'
import { LoadState } from './Feedback'
import { Personalization } from './Preferences'
import '../../styles/settings-studio.css'

const link = 'focus-ring inline-flex min-h-11 items-center gap-1 rounded-sm text-teal-500 underline'

function Storage() {
  const { t, locale } = useI18n()
  const quota = useResource(getStorageQuota)
  const data = quota.data
  return <>
    {!data ? <LoadState {...quota} /> : <>
      <p className="type-h3 tabular-nums">{t('settings.used', {
        used: formatBytes(data.used_bytes, locale), total: formatBytes(data.limit_bytes, locale),
      })}</p>
      <ProgressBar value={data.used_bytes} max={data.limit_bytes} label={t('settings.storage')} />
      {!data.upload_allowed && <p role="status">{t('settings.full')}</p>}
    </>}
    <div className="flex flex-wrap gap-x-6">
      <Link to="/storage" className={link}>{t('settings.openStorage')}</Link>
      <Link to="/settings/export" className={link}>{t('settings.export')}</Link>
    </div>
  </>
}

function Subscription() {
  const { t, locale } = useI18n()
  const { user, updatePlan } = useAuth()
  const billing = useResource(getMyPlan)
  const data = billing.data
  const usage = data?.usage
  const numbers = new Intl.NumberFormat(locale)
  useEffect(() => {
    if (user && data && user.plan !== data.plan) updatePlan(user.id, data.plan)
  }, [user, data, updatePlan])

  const meters = usage ? [
    { key: 'daily_tokens', used: usage.tokens_used, limit: usage.tokens_limit },
    { key: 'extra_chats', used: usage.extra_chats_used, limit: usage.extra_chats_limit },
    { key: 'storage_bytes', used: usage.storage_used_bytes, limit: usage.storage_limit_bytes },
  ] : []

  return <>
    {data ? <>
      <h3 className="type-h3">{t('billing.yourPlan', { plan: t('profile.plan.' + data.plan) })}</h3>
      <dl className="space-y-5">
        {meters.map(({ key, used, limit }) => {
          const label = t('billing.' + key)
          const format = (v: number) => key === 'storage_bytes' ? formatBytes(v, locale) : numbers.format(v)
          return <div key={key} className="space-y-2">
            <dt className="type-body-sm text-ink-2">{label}</dt>
            {used === null || limit === null ? <dd>{t('chat.usage.ownKey')}</dd> :
              <dd className="space-y-2 tabular-nums">
                <p>{t('settings.used', { used: format(used), total: format(limit) })}</p>
                <ProgressBar label={label} value={used} max={limit} showValue={false} />
                {used > limit && <p className="type-body-sm text-error">{t('billing.overLimit')}</p>}
                {key === 'daily_tokens' && data.reset && <p className="type-caption text-ink-muted">
                  {t('billing.reset', { time: formatDate(data.reset, locale) })}
                </p>}
              </dd>}
          </div>
        })}
      </dl>
    </> : <LoadState {...billing} />}
    <Link to="/plans" className={link}>{t('settings.compare')}<Icon name="chevronRight" size={16} /></Link>
  </>
}

function LegalLinks() {
  const { t } = useI18n()
  return <div className="flex flex-wrap gap-x-6">
    <Link to="/privacy" className={link}>{t('auth.legal.privacy')}</Link>
    <Link to="/terms" className={link}>{t('auth.legal.terms')}</Link>
  </div>
}

function Export() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return <>
    <p>{t('privacy.exportHint')}</p>
    <Button onClick={() => setOpen(true)}>{t('storage.export.title')}</Button>
    <ExportDialog open={open} onClose={close} />
  </>
}

const groups = [
  { title: 'personal', entries: [
    ['account', 'profile', '/settings#account', Account],
    ['personalization', 'palette', '/settings#personalization', Personalization],
    ['security', 'lock', '/settings#security', Security],
    ['plan', 'plans', '/settings#plan', Subscription],
  ] },
  { title: 'data', entries: [
    ['storage', 'storage', '/settings#storage', Storage],
    ['privacy', 'fileText', '/settings/privacy', LegalLinks],
    ['export', 'archive', '/settings/export', Export],
    ['delete', 'trash', '/settings/delete', DeleteAccount],
  ] },
] as const
const items = groups.flatMap(({ entries }) => [...entries])

function Identity() {
  const { user } = useAuth()
  const { locale } = useI18n()
  if (!user) return null
  const initials = user.displayName.trim().split(/\s+/).slice(0, 2)
    .map((part) => Array.from(part)[0]).join('').toLocaleUpperCase(locale)
  return <div className="settings-identity">
    <span className="settings-avatar" aria-hidden="true">{initials || <Icon name="profile" size={20} />}</span>
    <div className="min-w-0 wrap-anywhere">
      <p className="type-button">{user.displayName}</p>
      <p className="type-caption">@{user.username} <PlanBadge plan={user.plan} /></p>
    </div>
  </div>
}

export default function SettingsPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const destination = location.pathname === '/settings' ? '/settings' + location.hash : location.pathname
  const selected = items.find(([, , path]) => path === destination)
  const [id, , , Section] = selected ?? items[0]
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const nav = useRef<HTMLElement>(null)
  const previous = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (selected) heading.current?.focus()
    else if (previous.current) {
      nav.current?.querySelector<HTMLAnchorElement>('a[href="' + previous.current + '"]')?.focus()
    }
    previous.current = selected?.[2]
  }, [selected])

  return <div className="settings-studio">
    {location.pathname !== '/settings' && <header className="settings-title">
      <h1 className="type-h2">{t('app.sections.settings')}</h1>
    </header>}
    <div className="settings-body" data-detail={Boolean(selected)}>
      <nav ref={nav} className="settings-rail" aria-label={t('settings.sections')}>
        <Identity />
        {groups.map(({ title, entries }) => <div key={title} className="settings-links">
          <p className="type-caption text-ink-muted">{t('settings.' + title)}</p>
          {entries.map(([name, icon, path]) => <Link key={name} to={path}
            aria-current={name === id ? 'page' : undefined} data-section={name}
            className="focus-ring motion-standard">
            <Icon name={icon} size={20} /><span>{t('settings.' + name)}</span>
            <Icon name="chevronRight" size={16} />
          </Link>)}
        </div>)}
      </nav>
      <section className="settings-form" aria-labelledby={headingId}>
        <Link to="/settings" className="settings-back focus-ring">
          <Icon name="chevronLeft" size={16} />{t('settings.sections')}
        </Link>
        <div className="settings-pane space-y-5" key={selected?.[2] ?? id}>
          <h2 className="type-h2 focus-ring" id={headingId} tabIndex={-1} ref={heading}>{t('settings.' + id)}</h2>
          <Section />
        </div>
      </section>
    </div>
  </div>
}
