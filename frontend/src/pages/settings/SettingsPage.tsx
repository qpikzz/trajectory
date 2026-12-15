import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Button, Icon, ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import { getUsage } from '../chat/chat-api'
import { LLMBudgetIndicator } from '../chat/ChatUsage'
import { getStorageQuota } from '../storage/api'
import { ExportDialog } from '../storage/ExportDialog'
import { formatBytes } from '../storage/format'
import { Account, Security } from './Account'
import { get, useResource } from './api'
import { Consents } from './Consents'
import { DeleteAccount } from './Deletion'
import { LoadState } from './Feedback'
import { Personalization } from './Preferences'

const link = 'focus-ring inline-flex min-h-11 items-center rounded-sm text-teal-500 underline'

function Storage() {
  const { t, locale } = useI18n()
  const quota = useResource(getStorageQuota)
  const data = quota.data
  return <>
    {!data ? <LoadState {...quota} /> : <>
      <p>{t('settings.used', {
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

interface Summary {
  plan: 'free' | 'plus' | 'pro'
  usage: { extra_chats_used: number; extra_chats_limit: number; storage_used_bytes: number; storage_limit_bytes: number }
}
const loadPlan = (signal: AbortSignal) => get<Summary>('/billing/me', signal)

function Subscription() {
  const { t, locale } = useI18n()
  const { user } = useAuth()
  const billing = useResource(loadPlan)
  const usage = useResource(getUsage)
  const summary = billing.data?.usage
  return <>
    <h3 className="type-h3">{t('profile.plan.' + (billing.data?.plan ?? usage.data?.plan ?? user?.plan))}</h3>
    {usage.data ? <LLMBudgetIndicator usage={usage.data} /> : <LoadState {...usage} />}
    {summary && <dl className="space-y-3">
      <div><dt>{t('settings.chats')}</dt><dd>{t('settings.used', {
        used: summary.extra_chats_used, total: summary.extra_chats_limit,
      })}</dd></div>
      <div><dt>{t('settings.storage')}</dt><dd>{t('settings.used', {
        used: formatBytes(summary.storage_used_bytes, locale), total: formatBytes(summary.storage_limit_bytes, locale),
      })}</dd></div>
    </dl>}
    {billing.data ? <Link to="/plans" className={link}>{t('settings.compare')}</Link>
      : <LoadState {...billing} />}
  </>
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

const items = [
  ['account', 'profile', '/settings#account', Account],
  ['security', 'lock', '/settings#security', Security],
  ['personalization', 'palette', '/settings#personalization', Personalization],
  ['storage', 'storage', '/settings#storage', Storage],
  ['plan', 'plans', '/settings#plan', Subscription],
  ['privacy', 'fileText', '/settings/privacy', Consents],
  ['export', 'archive', '/settings/export', Export],
  ['delete', 'trash', '/settings/delete', DeleteAccount],
] as const

export default function SettingsPage() {
  const { t } = useI18n()
  const { location } = useRouter()
  const selected = items.find(([id, , path]) => path === location.pathname || '#' + id === location.hash)
  const [id, , , Section] = selected ?? items[0]
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (selected) heading.current?.focus() }, [selected])

  return <div className="min-w-0 text-ink">
    {location.pathname !== '/settings' && <h1 className="mb-5 type-h2">{t('app.sections.settings')}</h1>}
    <div className="flex min-w-0 flex-col items-start gap-5 lg:flex-row lg:gap-8">
      <nav className={cn('w-full shrink-0 space-y-1 lg:block lg:w-64', selected && 'hidden')}
        aria-label={t('settings.sections')}>
        {items.map(([name, icon, path]) => <Link key={name} to={path} aria-current={name === id ? 'page' : undefined}
          className={cn('focus-ring flex min-h-12 items-center gap-3 rounded-sm px-3 py-2 type-body-sm font-medium',
            id === name ? 'bg-teal-100 text-teal-500' : 'hover:bg-bg-raised', name === 'delete' && 'text-error')}>
          <Icon name={icon} size={20} /><span>{t('settings.' + name)}</span>
          <Icon name="chevronRight" className="ml-auto lg:hidden" size={16} />
        </Link>)}
      </nav>
      <section className={cn('w-full min-w-0 max-w-reading space-y-5 rounded-md border border-border-subtle bg-surface p-4 sm:p-6 lg:block',
        !selected && 'hidden')}>
        <Link to="/settings" className="focus-ring inline-flex min-h-11 items-center gap-2 text-teal-500 lg:hidden">
          <Icon name="chevronLeft" size={16} />{t('settings.sections')}
        </Link>
        <h2 className="type-h3" tabIndex={-1} ref={heading}>{t('settings.' + id)}</h2>
        <Section />
      </section>
    </div>
  </div>
}
