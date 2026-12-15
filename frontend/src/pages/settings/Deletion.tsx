import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { logout } from '../../auth/api'
import { useAuth } from '../../auth/useAuth'
import { Button, Checkbox, Input, Modal, PasswordInput } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { Link } from '../../router/Link'
import { formatDate } from '../storage/format'
import { deletionPath, get, useAction, write, type Deletion } from './api'
import { DeletionContext } from './deletion-context'
import { Feedback, LoadState } from './Feedback'

const none: Deletion = { status: 'none', execute_after: null, cancelable: false }

export function DeletionGuard({ children, settings }: { children: ReactNode; settings: boolean }) {
  const { t, locale } = useI18n()
  const { signOut } = useAuth()
  const [job, setJob] = useState<Deletion | null>()
  const [now, setNow] = useState(Date.now)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const action = useAction()
  const heading = useRef<HTMLHeadingElement>(null)
  const active = job?.status === 'scheduled' || job?.status === 'running'
  const retry = useCallback(() => setRevision((value) => value + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    void get<Deletion>(deletionPath, controller.signal).then((status) => {
      if (!controller.signal.aborted) {
        setJob(status)
        setFailed(false)
      }
    }, (error) => {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 404) setJob(null)
      else setFailed(true)
    })
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    window.addEventListener('focus', retry)
    return () => window.removeEventListener('focus', retry)
  }, [retry])

  useEffect(() => {
    if (!active) return
    heading.current?.focus()
    const timer = window.setInterval(() => { setNow(Date.now()); retry() }, 30_000)
    return () => window.clearInterval(timer)
  }, [active, retry])

  function schedule(status: Deletion) {
    setJob(status)
    retry()
  }

  if (active) {
    return <main className="mx-auto max-w-reading space-y-5 p-6">
      <h1 className="type-h2" ref={heading} tabIndex={-1}>{t('settings.delete')}</h1>
      <p role="status">{t(job.status === 'running' ? 'privacy.running' : 'privacy.scheduled', {
        date: formatDate(job.execute_after, locale),
      })}</p>
      <Feedback {...action} />
      <div className="flex flex-wrap gap-3">
        {job.status === 'scheduled' && job.cancelable && job.execute_after && Date.parse(job.execute_after) > now &&
          <Button loading={action.busy} onClick={() => void action.run(async () => {
            await write(deletionPath, 'DELETE')
            schedule({ ...none, status: 'cancelled' })
          })}>{t('privacy.cancelDeletion')}</Button>}
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          await logout()
          signOut()
        })}>{t('settings.logout')}</Button>
      </div>
    </main>
  }
  if (settings && job === undefined) {
    return <main className="mx-auto max-w-reading p-6">
      <LoadState error={failed ? 'settings.failure' : undefined} retry={retry} />
    </main>
  }
  return <DeletionContext.Provider value={{ available: !!job && !failed, schedule }}>
    {job?.status === 'cancelled' && settings && <p role="status" className="p-3 text-success">{t('privacy.cancelled')}</p>}
    {children}
  </DeletionContext.Provider>
}

// Never perform a destructive or restorative action on the first GET of a mail link.
export function CancellationLink({ token }: { token: string }) {
  const { t } = useI18n()
  const action = useAction()
  const [done, setDone] = useState(false)
  useEffect(() => {
    window.history.replaceState(null, '', '/settings/delete')
  }, [])
  return <main className="mx-auto max-w-reading space-y-4 p-6">
    <h1 className="type-h2">{t('privacy.cancelDeletion')}</h1>
    <Feedback {...action} />
    {!done ? <Button loading={action.busy} onClick={() => void action.run(async () => {
      await write(deletionPath + '/cancel', 'POST', { cancel_token: token })
      setDone(true)
    }, 'privacy.cancelled')}>{t('settings.confirm')}</Button> : null}
    <Link to="/" className="focus-ring block py-3 text-teal-500 underline">{t('common.actions.backHome')}</Link>
  </main>
}

export function DeleteAccount() {
  const { t } = useI18n()
  const { available } = useContext(DeletionContext)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return <>
    <p>{t('privacy.warning')}</p>
    <Link to="/settings/export" className="focus-ring inline-flex min-h-11 items-center text-teal-500 underline">
      {t('settings.export')}
    </Link>
    {available
      ? <div><Button variant="destructive" onClick={() => setOpen(true)}>{t('privacy.request')}</Button></div>
      : <p role="status" className="type-body-sm text-ink-2">{t('privacy.unavailable')}</p>}
    {open && <DeleteConfirmation close={close} />}
  </>
}

function DeleteConfirmation({ close }: { close: () => void }) {
  const { t } = useI18n()
  const { schedule } = useContext(DeletionContext)
  const [challenge, setChallenge] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const action = useAction()
  const closing = useCallback(() => { if (!action.busy) close() }, [action.busy, close])

  return <Modal title={t('settings.delete')} open onClose={closing}>
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      const fields = Object.fromEntries(new FormData(event.currentTarget))
      void action.run(async () => {
        if (!challenge) {
          const result = await write<{ challenge_id: string }>(deletionPath + '/step-up', 'POST', fields)
          setChallenge(result.challenge_id)
        } else if (confirmed) {
          const job = await write<Deletion>(deletionPath, 'POST', {
            ...fields, confirm: true, challenge_id: challenge,
          })
          schedule({ ...job, cancelable: true })
        }
      })
    }}>
      <p className="type-body-sm">{t('privacy.warning')}</p>
      <PasswordInput name="current_password" label={t('settings.password')} autoComplete="current-password" required
        readOnly={!!challenge} disabled={action.busy} />
      {challenge && <>
        <Input label={t('privacy.code')} name="second_factor_code" pattern="[0-9]{6}" inputMode="numeric"
          autoComplete="one-time-code" maxLength={6} required />
        <Checkbox label={t('privacy.understand')} checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
      </>}
      <Feedback {...action} />
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={action.busy} onClick={closing}>{t('settings.cancel')}</Button>
        <Button type="submit" variant={challenge ? 'destructive' : 'primary'} loading={action.busy}
          disabled={!!challenge && !confirmed}>{t(challenge ? 'privacy.request' : 'privacy.sendCode')}</Button>
      </div>
    </form>
  </Modal>
}
