import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { BrandLogo, Button, Card, EmptyState, Input, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { useRouter } from '../../router/useRouter'
import {
  adminErrorKey,
  blockUser,
  changePlan,
  clearCooldown,
  coinCorrection,
  getMetrics,
  getModerationEvent,
  listAudit,
  listModeration,
  listUsers,
  removePenalty,
  requestReauth,
  reviewModeration,
  unblockUser,
  type AdminMetrics,
  type AdminUser,
  type AuditItem,
} from './api'

type QueryState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; error: unknown }

function useQuery<T>(loader: (signal: AbortSignal) => Promise<T>, deps: unknown[]): QueryState<T> & { reload: () => void } {
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loader(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setState({ status: 'ready', data }) },
      (error) => { if (!controller.signal.aborted) setState({ status: 'error', error }) },
    )
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  const reload = useCallback(() => setTick((value) => value + 1), [])
  return { ...state, reload }
}

function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(parsed)
}

function StatusBlock({ state, onRetry }: { state: QueryState<unknown>; onRetry: () => void }) {
  const { t } = useI18n()
  if (state.status === 'loading') {
    return <p role="status" aria-live="polite" className="type-body text-ink-2">{t('admin.loading')}</p>
  }
  if (state.status === 'ready') return null
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-sm border border-error bg-surface p-4">
      <p className="type-body-sm text-ink">{t(adminErrorKey(state.error))}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>{t('admin.error.retry')}</Button>
    </div>
  )
}

function AdminShell({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const { location } = useRouter()
  const links = [
    { to: '/admin', key: 'admin.nav.dashboard', active: location.pathname === '/admin' },
    { to: '/admin/users', key: 'admin.nav.users', active: location.pathname.startsWith('/admin/users') },
    { to: '/admin/moderation', key: 'admin.nav.moderation', active: location.pathname.startsWith('/admin/moderation') },
    { to: '/admin/audit', key: 'admin.nav.audit', active: location.pathname.startsWith('/admin/audit') },
  ]
  return (
    <div className="min-h-screen bg-bg-base text-ink">
      <header className="flex flex-wrap items-center gap-4 border-b border-border-subtle bg-surface px-4 py-3 md:px-8">
        <BrandLogo size="sm" />
        <span className="type-caption text-ink-muted">{t('admin.title')}</span>
        <nav aria-label={t('admin.nav.label')} className="ms-auto flex flex-wrap items-center gap-2">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              aria-current={link.active ? 'page' : undefined}
              className={link.active
                ? 'focus-ring motion-standard inline-flex min-h-11 items-center rounded-sm bg-teal-100 px-3 type-body-sm text-ink'
                : 'focus-ring motion-standard inline-flex min-h-11 items-center rounded-sm px-3 type-body-sm text-ink-2 hover:bg-bg-raised'}
            >
              {t(link.key)}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto flex max-w-dashboard flex-col gap-6 p-4 md:p-8">{children}</main>
    </div>
  )
}

function DataTable({ caption, headers, rows }: { caption: string; headers: string[]; rows: Array<Array<ReactNode>> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left type-body-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border-subtle text-ink-2">
            {headers.map((header) => <th key={header} scope="col" className="px-2 py-2 font-medium">{header}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, index) => (
            <tr key={index} className="border-b border-border-subtle align-top">
              {cells.map((cell, cellIndex) => <td key={cellIndex} className="px-2 py-2 text-ink">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DashboardPage() {
  const { t } = useI18n()
  const [period, setPeriod] = useState('7d')
  const [grain, setGrain] = useState('day')
  const state = useQuery<AdminMetrics>(
    (signal) => getMetrics(period, grain, signal), [period, grain],
  )
  const data = state.status === 'ready' ? state.data : null
  const suppressed = Boolean(data?.cohort_suppressed)
  const value = (input: number | null | undefined) =>
    input === null || input === undefined ? t('admin.dashboard.noValue') : new Intl.NumberFormat().format(input)

  return (
    <section aria-labelledby="admin-dashboard-title" className="flex flex-col gap-4">
      <h1 id="admin-dashboard-title" className="type-h2 text-ink">{t('admin.dashboard.title')}</h1>
      <Card className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1 type-body-sm text-ink">
            {t('admin.dashboard.periodLabel')}
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              className="min-h-11 rounded-sm border border-border bg-surface px-3 text-ink focus-ring"
            >
              {['7d', '30d', '90d'].map((item) => (
                <option key={item} value={item}>{t(`admin.dashboard.periods.${item}`)}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 type-body-sm text-ink">
            {t('admin.dashboard.grainLabel')}
            <select
              value={grain}
              onChange={(event) => setGrain(event.target.value)}
              className="min-h-11 rounded-sm border border-border bg-surface px-3 text-ink focus-ring"
            >
              {['day', 'week'].map((item) => (
                <option key={item} value={item}>{t(`admin.dashboard.grains.${item}`)}</option>
              ))}
            </select>
          </label>
        </div>
        <div aria-live="polite">
          <StatusBlock state={state} onRetry={state.reload} />
        </div>
        {data && suppressed ? (
          <p role="status" className="type-body-sm text-ink-2">{t('admin.dashboard.suppressed')}</p>
        ) : null}
        {data && !suppressed ? (
          data.registrations === 0 && data.active_users === 0 && data.llm_tokens.length === 0 && data.errors.length === 0 ? (
            <EmptyState title={t('admin.dashboard.empty')} />
          ) : (
            <>
              <p className="type-body-sm text-ink-2">
                {t('admin.dashboard.summary', {
                  period: t(`admin.dashboard.periods.${period}`),
                  registrations: value(data.registrations),
                  activeUsers: value(data.active_users),
                })}
              </p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="p-4">
                  <h2 className="type-caption text-ink-2">{t('admin.dashboard.registrations')}</h2>
                  <p className="type-h2 text-ink">{value(data.registrations)}</p>
                </Card>
                <Card className="p-4">
                  <h2 className="type-caption text-ink-2">{t('admin.dashboard.activeUsers')}</h2>
                  <p className="type-h2 text-ink">{value(data.active_users)}</p>
                </Card>
                {data.llm_tokens.map((entry) => (
                  <Card key={entry.plan} className="p-4">
                    <h2 className="type-caption text-ink-2">{t('admin.dashboard.llmUsage')} · {entry.plan}</h2>
                    <p className="type-h2 text-ink">{value(entry.tokens)}</p>
                  </Card>
                ))}
              </div>
              <DataTable
                caption={t('admin.dashboard.tableCaption')}
                headers={[t('admin.dashboard.plan'), t('admin.dashboard.tokens')]}
                rows={data.llm_tokens.map((entry) => [entry.plan, value(entry.tokens)])}
              />
              <DataTable
                caption={t('admin.dashboard.errors')}
                headers={[t('admin.dashboard.code'), t('admin.dashboard.count')]}
                rows={data.errors.map((entry) => [
                  entry.code,
                  entry.suppressed ? t('admin.dashboard.noValue') : value(entry.count),
                ])}
              />
            </>
          )
        ) : null}
      </Card>
    </section>
  )
}

type DialogExtra = 'none' | 'coin' | 'penalty'

function AdminActionDialog({
  open, titleKey, reasons, extra, action, targetId, eventId, onClose, onDone,
}: {
  open: boolean
  titleKey: string
  reasons: string[]
  extra: DialogExtra
  action: string
  targetId?: string
  eventId?: string
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useI18n()
  const [reason, setReason] = useState(reasons[0])
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [source, setSource] = useState('')
  const [amount, setAmount] = useState('')
  const [plan, setPlan] = useState('plus')
  const [penaltyId, setPenaltyId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setReason(reasons[0])
      setPassword('')
      setCode('')
      setSource('')
      setAmount('')
      setPlan('plus')
      setPenaltyId('')
      setError(null)
      setBusy(false)
    }
  }, [open, reasons])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const reauth = await requestReauth(password, action, code || undefined)
      if (action.startsWith('review:') && eventId) {
        await reviewModeration(eventId, action.slice('review:'.length), reason, reauth.reauth_token)
      } else if (extra === 'coin' && targetId) {
        await coinCorrection(targetId, source.trim(), Number(amount), reason, reauth.reauth_token)
      } else if (extra === 'penalty') {
        await removePenalty(penaltyId.trim(), reason, reauth.reauth_token)
      } else if (targetId && action === 'change_plan') {
        await changePlan(targetId, plan, reason, reauth.reauth_token)
      } else if (targetId && action === 'block') {
        await blockUser(targetId, reason, reauth.reauth_token)
      } else if (targetId && action === 'unblock') {
        await unblockUser(targetId, reason, reauth.reauth_token)
      } else if (targetId && action === 'clear_cooldown') {
        await clearCooldown(targetId, reason, reauth.reauth_token)
      }
      onDone()
      onClose()
    } catch (caught) {
      setError(adminErrorKey(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t(titleKey)}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {extra === 'coin' ? (
          <>
            <Input label={t('admin.users.sourceTransaction')} value={source}
                   onChange={(event) => setSource(event.target.value)} required />
            <Input label={t('admin.users.amount')} type="number" value={amount}
                   onChange={(event) => setAmount(event.target.value)} required />
          </>
        ) : null}
        {extra === 'penalty' ? (
          <Input label={t('admin.users.penaltyId')} value={penaltyId}
                 onChange={(event) => setPenaltyId(event.target.value)} required />
        ) : null}
        {action === 'change_plan' ? (
          <label className="flex flex-col gap-1 type-body-sm text-ink">
            {t('admin.users.plan')}
            <select value={plan} onChange={(event) => setPlan(event.target.value)}
                    className="min-h-11 rounded-sm border border-border bg-surface px-3 text-ink focus-ring">
              {['free', 'plus', 'pro'].map((item) => (
                <option key={item} value={item}>{t(`admin.users.plans.${item}`)}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex flex-col gap-1 type-body-sm text-ink">
          {t('admin.dialog.reasonLabel')}
          <select value={reason} onChange={(event) => setReason(event.target.value)}
                  className="min-h-11 rounded-sm border border-border bg-surface px-3 text-ink focus-ring">
            {reasons.map((item) => (
              <option key={item} value={item}>{t(`admin.dialog.reasons.${item}`)}</option>
            ))}
          </select>
        </label>
        <Input label={t('admin.dialog.passwordLabel')} type="password" value={password}
               onChange={(event) => setPassword(event.target.value)} required
               autoComplete="current-password" />
        <Input label={t('admin.dialog.codeLabel')} inputMode="numeric" value={code}
               onChange={(event) => setCode(event.target.value)} maxLength={6}
               autoComplete="one-time-code" />
        {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('admin.dialog.cancel')}</Button>
          <Button type="submit" loading={busy}>{busy ? t('admin.dialog.inProgress') : t('admin.dialog.confirm')}</Button>
        </div>
      </form>
    </Modal>
  )
}

function UsersPage({ targetId }: { targetId?: string }) {
  const { t, locale } = useI18n()
  const [term, setTerm] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [cursor, setCursor] = useState<string | null>(null)
  const [action, setAction] = useState<null | { titleKey: string; action: string; reasons: string[]; extra: DialogExtra }>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const list = useQuery(
    (signal) => listUsers(submitted || (targetId ?? ''), cursor, signal), [submitted, cursor, targetId],
  )
  const items = list.status === 'ready' ? list.data.items : []
  const detailFromList = targetId ? items.find((item) => item.id === targetId) : undefined
  const detail = useQuery(
    async (signal) => targetId && !detailFromList
      ? (await listUsers(targetId, null, signal)).items.find((item) => item.id === targetId) ?? null
      : detailFromList ?? null,
    [targetId, detailFromList],
  )
  const selected: AdminUser | null | undefined =
    detailFromList ?? (detail.status === 'ready' ? detail.data : undefined)

  function search(event: FormEvent) {
    event.preventDefault()
    setCursor(null)
    setSubmitted(term.trim())
  }

  function statusLabel(user: AdminUser) {
    const key = `admin.users.statuses.${user.status}`
    const translated = t(key)
    return translated === key ? user.status : translated
  }

  function planLabel(plan: string) {
    const key = `admin.users.plans.${plan}`
    const translated = t(key)
    return translated === key ? plan : translated
  }

  if (targetId) {
    return (
      <section aria-labelledby="admin-user-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/admin/users" className="focus-ring inline-flex min-h-11 items-center rounded-sm px-2 type-body-sm text-teal-500 underline">
            {t('admin.users.back')}
          </Link>
          <h1 id="admin-user-title" className="type-h2 text-ink">{t('admin.users.title')}</h1>
        </div>
        <p aria-live="polite" className="type-body-sm text-success">{notice ? t('admin.users.success') : ''}</p>
        {detail.status === 'error' ? <StatusBlock state={detail} onRetry={detail.reload} /> : null}
        {detail.status === 'loading' ? (
          <p role="status" className="type-body text-ink-2">{t('admin.loading')}</p>
        ) : null}
        {detail.status === 'ready' && selected === null ? (
          <EmptyState title={t('admin.users.notFound')} />
        ) : null}
        {selected ? (
          <>
            <Card className="flex flex-col gap-3 p-4">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div><dt className="type-caption text-ink-2">{t('admin.users.id')}</dt><dd className="type-body text-ink wrap-anywhere">{selected.id}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.users.username')}</dt><dd className="type-body text-ink">{selected.username}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.users.email')}</dt><dd className="type-body text-ink" aria-label={t('admin.users.email')}>{selected.email_masked}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.users.status')}</dt><dd className="type-body text-ink">{statusLabel(selected)}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.users.plan')}</dt><dd className="type-body text-ink">{planLabel(selected.plan)}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.users.created')}</dt><dd className="type-body text-ink">{formatDate(selected.created_at, locale)}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.users.lastActive')}</dt><dd className="type-body text-ink">{formatDate(selected.last_active_at, locale)}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.users.usage')}</dt><dd className="type-body text-ink">{selected.usage_summary?.tokens_used ?? '—'} / {selected.usage_summary?.tokens_limit ?? '—'}</dd></div>
              </dl>
            </Card>
            <Card className="flex flex-col gap-3 p-4">
              <h2 className="type-title text-ink">{t('admin.users.actionsTitle')}</h2>
              <div className="flex flex-wrap gap-2">
                {selected.status === 'disabled' ? (
                  <Button variant="secondary" onClick={() => setAction({ titleKey: 'admin.users.unblock', action: 'unblock', reasons: ['support', 'correction'], extra: 'none' })}>{t('admin.users.unblock')}</Button>
                ) : (
                  <Button variant="destructive" onClick={() => setAction({ titleKey: 'admin.users.block', action: 'block', reasons: ['policy', 'abuse', 'support'], extra: 'none' })}>{t('admin.users.block')}</Button>
                )}
                <Button variant="secondary" onClick={() => setAction({ titleKey: 'admin.users.changePlan', action: 'change_plan', reasons: ['pilot', 'support', 'correction'], extra: 'none' })}>{t('admin.users.changePlan')}</Button>
                <Button variant="secondary" onClick={() => setAction({ titleKey: 'admin.users.coinCorrection', action: 'coin_correction', reasons: ['correction', 'support'], extra: 'coin' })}>{t('admin.users.coinCorrection')}</Button>
                <Button variant="secondary" onClick={() => setAction({ titleKey: 'admin.users.resetCooldown', action: 'clear_cooldown', reasons: ['policy', 'support'], extra: 'none' })}>{t('admin.users.resetCooldown')}</Button>
                <Button variant="ghost" onClick={() => setAction({ titleKey: 'admin.users.removePenalty', action: 'remove_penalty', reasons: ['correction', 'support'], extra: 'penalty' })}>{t('admin.users.removePenalty')}</Button>
              </div>
            </Card>
            {action ? (
              <AdminActionDialog
                open
                titleKey={action.titleKey}
                reasons={action.reasons}
                extra={action.extra}
                action={action.action}
                targetId={selected.id}
                onClose={() => setAction(null)}
                onDone={() => { setNotice('done'); detail.reload(); list.reload() }}
              />
            ) : null}
          </>
        ) : null}
      </section>
    )
  }

  return (
    <section aria-labelledby="admin-users-title" className="flex flex-col gap-4">
      <h1 id="admin-users-title" className="type-h2 text-ink">{t('admin.users.title')}</h1>
      <form className="flex flex-wrap items-end gap-3" onSubmit={search}>
        <Input
          label={t('admin.users.searchLabel')}
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          containerClassName="min-w-60 flex-1"
        />
        <Button type="submit">{t('admin.users.search')}</Button>
      </form>
      <StatusBlock state={list} onRetry={list.reload} />
      {list.status === 'ready' && items.length === 0 ? (
        <EmptyState title={t('admin.users.searchEmpty')} />
      ) : null}
      {list.status === 'ready' && items.length > 0 ? (
        <Card className="p-4">
          <DataTable
            caption={t('admin.users.title')}
            headers={[t('admin.users.username'), t('admin.users.email'), t('admin.users.status'), t('admin.users.plan'), t('admin.users.search')]}
            rows={items.map((user) => [
              user.username,
              <span key="email" aria-label={t('admin.users.sensitiveEmail')}>{user.email_masked}</span>,
              statusLabel(user),
              planLabel(user.plan),
              <Link key="open" to={`/admin/users/${user.id}`} className="focus-ring inline-flex min-h-11 items-center text-teal-500 underline">
                {t('admin.users.open')}
              </Link>,
            ])}
          />
          {list.data.next_cursor ? (
            <div className="mt-3">
              <Button variant="secondary" size="sm" onClick={() => setCursor(list.data.next_cursor)}>
                {t('admin.audit.loadMore')}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </section>
  )
}

function ModerationPage() {
  const { t, locale } = useI18n()
  const [kind, setKind] = useState('safety')
  const [status, setStatus] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const list = useQuery(
    (signal) => listModeration(kind, status, null, signal), [kind, status],
  )
  const detail = useQuery(
    (signal) => selected ? getModerationEvent(selected, signal) : Promise.resolve(null),
    [selected],
  )
  const [action, setAction] = useState<null | { titleKey: string; action: string; extra: DialogExtra; targetId?: string; eventId?: string }>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const items = list.status === 'ready' ? list.data.items : []

  function statusLabel(value: string) {
    const key = `admin.moderation.statuses.${value}`
    const translated = t(key)
    return translated === key ? value : translated
  }

  return (
    <section aria-labelledby="admin-moderation-title" className="flex flex-col gap-4">
      <h1 id="admin-moderation-title" className="type-h2 text-ink">{t('admin.moderation.title')}</h1>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1 type-body-sm text-ink">
          {t('admin.moderation.kind')}
          <select value={kind} onChange={(event) => { setKind(event.target.value); setSelected(null) }}
                  className="min-h-11 rounded-sm border border-border bg-surface px-3 text-ink focus-ring">
            {['safety', 'quarantine'].map((item) => (
              <option key={item} value={item}>{t(`admin.moderation.kinds.${item}`)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 type-body-sm text-ink">
          {t('admin.moderation.statusFilter')}
          <select value={status} onChange={(event) => { setStatus(event.target.value); setSelected(null) }}
                  className="min-h-11 rounded-sm border border-border bg-surface px-3 text-ink focus-ring">
            <option value="">{t('admin.moderation.all')}</option>
            {['queued', 'reviewed', 'escalated', 'closed'].map((item) => (
              <option key={item} value={item}>{statusLabel(item)}</option>
            ))}
          </select>
        </label>
      </div>
      <p aria-live="polite" className="type-body-sm text-success">{notice ?? ''}</p>
      <StatusBlock state={list} onRetry={list.reload} />
      {list.status === 'ready' && items.length === 0 ? (
        <EmptyState title={t('admin.moderation.empty')} />
      ) : null}
      {list.status === 'ready' && items.length > 0 ? (
        <Card className="p-4">
          <DataTable
            caption={t('admin.moderation.title')}
            headers={[t('admin.moderation.event'), t('admin.moderation.category'), t('admin.moderation.level'), t('admin.moderation.status'), t('admin.moderation.created')]}
            rows={items.map((item) => [
              <button
                key="open"
                type="button"
                className="focus-ring inline-flex min-h-11 items-center text-teal-500 underline"
                aria-pressed={selected === item.event_id}
                onClick={() => setSelected(item.event_id)}
              >
                {item.event_id}
              </button>,
              item.category ?? '—',
              item.level ?? '—',
              statusLabel(item.status),
              formatDate(item.created_at, locale),
            ])}
          />
        </Card>
      ) : null}
      {selected ? (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="type-title text-ink">{t('admin.moderation.detailTitle')}</h2>
          <p className="type-caption text-ink-2">{t('admin.moderation.metadataOnly')}</p>
          <StatusBlock state={detail} onRetry={detail.reload} />
          {detail.status === 'ready' && detail.data ? (
            <>
              <dl className="grid gap-3 sm:grid-cols-2">
                <div><dt className="type-caption text-ink-2">{t('admin.moderation.event')}</dt><dd className="type-body text-ink wrap-anywhere">{detail.data.event_id}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.moderation.category')}</dt><dd className="type-body text-ink">{detail.data.category ?? '—'}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.moderation.level')}</dt><dd className="type-body text-ink">{detail.data.level ?? '—'}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.moderation.status')}</dt><dd className="type-body text-ink">{statusLabel(detail.data.status)}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.moderation.created')}</dt><dd className="type-body text-ink">{formatDate(detail.data.created_at, locale)}</dd></div>
                <div><dt className="type-caption text-ink-2">{t('admin.moderation.reason')}</dt><dd className="type-body text-ink">{detail.data.reason_code ?? '—'}</dd></div>
                {detail.data.document_type ? (
                  <div><dt className="type-caption text-ink-2">{t('admin.moderation.document')}</dt><dd className="type-body text-ink">{detail.data.document_type} · {detail.data.size_bytes ?? '—'}</dd></div>
                ) : null}
              </dl>
              {detail.data.fragment ? (
                <div>
                  <h3 className="type-caption text-ink-2">{t('admin.moderation.fragment')}</h3>
                  <p className="type-body-sm whitespace-pre-wrap rounded-sm border border-border-subtle bg-bg-raised p-3 text-ink">{detail.data.fragment}</p>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {['reviewed', 'escalated', 'closed'].map((decision) => (
                  <Button key={decision} variant={decision === 'closed' ? 'destructive' : 'secondary'}
                          onClick={() => setAction({ titleKey: `admin.moderation.decisions.${decision}`, action: `review:${decision}`, extra: 'none', eventId: selected ?? undefined })}>
                    {t(`admin.moderation.decisions.${decision}`)}
                  </Button>
                ))}
                {detail.data.target_user_id ? (
                  <Button variant="ghost" onClick={() => setAction({ titleKey: 'admin.moderation.cooldown', action: 'clear_cooldown', extra: 'none', targetId: detail.data!.target_user_id ?? undefined })}>
                    {t('admin.moderation.cooldown')}
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </Card>
      ) : null}
      {action ? (
        <AdminActionDialog
          open
          titleKey={action.titleKey}
          reasons={['policy', 'abuse', 'support', 'correction']}
          extra={action.extra}
          action={action.action}
          targetId={action.targetId}
          eventId={action.eventId}
          onClose={() => setAction(null)}
          onDone={() => {
            setNotice(action.action.startsWith('review:') ? t('admin.moderation.reviewed') : t('admin.moderation.cooldownDone'))
            detail.reload()
            list.reload()
          }}
        />
      ) : null}
    </section>
  )
}

function AuditPage() {
  const { t, locale } = useI18n()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [applied, setApplied] = useState({ from: '', to: '', action: '' })
  const [cursor, setCursor] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const state = useQuery(
    (signal) => listAudit({ ...applied, cursor }, signal), [applied, cursor],
  )
  const items: AuditItem[] = state.status === 'ready' ? state.data.items : []

  function apply(event: FormEvent) {
    event.preventDefault()
    setCursor(null)
    setApplied({ from, to, action: actionFilter })
  }

  return (
    <section aria-labelledby="admin-audit-title" className="flex flex-col gap-4">
      <h1 id="admin-audit-title" className="type-h2 text-ink">{t('admin.audit.title')}</h1>
      <p className="type-body-sm text-ink-2">{t('admin.audit.readOnly')}</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={apply}>
        <Input label={t('admin.audit.action')} value={actionFilter}
               onChange={(event) => setActionFilter(event.target.value)} containerClassName="min-w-48" />
        <Input label={t('admin.audit.from')} type="date" value={from}
               onChange={(event) => setFrom(event.target.value)} containerClassName="min-w-44" />
        <Input label={t('admin.audit.to')} type="date" value={to}
               onChange={(event) => setTo(event.target.value)} containerClassName="min-w-44" />
        <Button type="submit">{t('admin.audit.apply')}</Button>
      </form>
      <StatusBlock state={state} onRetry={state.reload} />
      {state.status === 'ready' && items.length === 0 ? <EmptyState title={t('admin.audit.empty')} /> : null}
      {state.status === 'ready' && items.length > 0 ? (
        <Card className="p-4">
          <DataTable
            caption={t('admin.audit.title')}
            headers={[t('admin.audit.created'), t('admin.audit.action'), t('admin.audit.actor'), t('admin.audit.target'), t('admin.audit.result'), t('admin.audit.ip')]}
            rows={items.map((item) => [
              <button key="open" type="button" className="focus-ring inline-flex min-h-11 items-center text-teal-500 underline"
                      aria-expanded={expanded === item.id} onClick={() => setExpanded(expanded === item.id ? null : item.id)}>
                {formatDate(item.created_at, locale)}
              </button>,
              item.action,
              item.actor_ref,
              item.target_ref ?? '—',
              item.result_code ?? '—',
              item.ip_truncated ?? '—',
            ])}
          />
          {expanded ? (() => {
            const item = items.find((entry) => entry.id === expanded)
            if (!item) return null
            return (
              <div className="mt-3 rounded-sm border border-border-subtle bg-bg-raised p-3">
                <h2 className="type-caption text-ink-2">{t('admin.audit.details')}</h2>
                <pre className="overflow-x-auto type-caption text-ink">{JSON.stringify(item.metadata ?? {}, null, 2)}</pre>
              </div>
            )
          })() : null}
          {state.data.next_cursor ? (
            <div className="mt-3">
              <Button variant="secondary" size="sm" onClick={() => setCursor(state.data.next_cursor)}>
                {t('admin.audit.loadMore')}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </section>
  )
}

export function AdminPage() {
  const { location } = useRouter()
  const path = location.pathname
  const usersMatch = /^\/admin\/users\/([^/]+)\/?$/.exec(path)
  const section = useMemo(() => {
    if (path.startsWith('/admin/users')) return 'users'
    if (path.startsWith('/admin/moderation')) return 'moderation'
    if (path.startsWith('/admin/audit')) return 'audit'
    return 'dashboard'
  }, [path])

  return (
    <AdminShell>
      {section === 'dashboard' ? <DashboardPage /> : null}
      {section === 'users' ? <UsersPage targetId={usersMatch ? decodeURIComponent(usersMatch[1]) : undefined} /> : null}
      {section === 'moderation' ? <ModerationPage /> : null}
      {section === 'audit' ? <AuditPage /> : null}
    </AdminShell>
  )
}
