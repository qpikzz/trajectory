import { useState, type FormEvent } from 'react'
import { clearCsrfToken } from '../../auth/api'
import { useAuth } from '../../auth/useAuth'
import { Button, Icon, Input, Modal, PasswordInput } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { saveProfile } from '../profile/api'
import { formatDate } from '../storage/format'
import { get, useAction, useResource, write, type Session } from './api'
import { Feedback, LoadState } from './Feedback'

function fields(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  return Object.fromEntries(new FormData(event.currentTarget))
}

function EmailChange() {
  const { t } = useI18n()
  const [change, setChange] = useState('')
  const [masked, setMasked] = useState('')
  const action = useAction()

  function submit(event: FormEvent<HTMLFormElement>) {
    const values = fields(event)
    const form = event.currentTarget
    void action.run(async () => {
      if (!change) {
        const result = await write<{ change_id: string }>('/settings/email-change', 'POST', values)
        setChange(result.change_id)
      } else {
        const result = await write<{ email_masked: string }>('/settings/email-change/confirm', 'POST', {
          ...values, change_id: change,
        })
        setMasked(result.email_masked)
        setChange('')
      }
      form.reset()
    }, change ? 'settings.emailChanged' : 'settings.codesSent')
  }

  return (
    <form className="space-y-4 border-t border-border-subtle pt-5" onSubmit={submit}>
      <div className="space-y-1">
        <h3 className="type-h3">{t('settings.email')}</h3>
        {!change && <p className="type-body-sm text-ink-2">{t('settings.emailHint')}</p>}
      </div>
      {masked && <p className="type-body-sm">{masked}</p>}
      <fieldset key={change} className="grid min-w-0 gap-4" disabled={action.busy}>
        {!change ? <>
          <Input name="new_email" type="email" label={t('settings.newEmail')} required autoComplete="email" maxLength={254} />
          <PasswordInput name="current_password" label={t('settings.password')} autoComplete="current-password" required />
        </> : <>
          <Input name="old_email_code" label={t('settings.oldCode')} required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" />
          <Input name="new_email_code" label={t('settings.newCode')} required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" />
        </>}
      </fieldset>
      <Feedback {...action} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={action.busy}>{t(change ? 'settings.confirm' : 'settings.sendCodes')}</Button>
        {change && <Button variant="ghost" disabled={action.busy} onClick={() => { setChange(''); action.clear() }}>
          {t('settings.cancel')}
        </Button>}
      </div>
    </form>
  )
}

export function Account() {
  const { t } = useI18n()
  const { user, updateDisplayName } = useAuth()
  const [name, setName] = useState(user?.displayName || '')
  const action = useAction()
  if (!user) return null
  const dirty = name !== user.displayName
  return <>
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      void action.run(async () => {
        const profile = await saveProfile({ display_name: name.trim() }, new AbortController().signal)
        setName(profile.display_name)
        updateDisplayName(user.id, profile.display_name)
      }, 'settings.saved')
    }}>
      <Input label={t('profile.display_name')} value={name} onChange={(event) => {
        setName(event.target.value)
        action.clear()
      }} hint={'@' + user.username} required maxLength={40} autoComplete="nickname" disabled={action.busy} />
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" loading={action.busy} disabled={!name.trim() || name.trim() === user.displayName}>
          {t('profile.save')}
        </Button>
        {dirty && <Button variant="ghost" disabled={action.busy} onClick={() => {
          setName(user.displayName)
          action.clear()
        }}>{t('settings.discard')}</Button>}
        <Link className="focus-ring ml-auto inline-flex min-h-11 items-center gap-1 rounded-sm text-teal-500" to="/profile">
          {t('app.sections.profile')} <Icon name="chevronRight" size={16} />
        </Link>
      </div>
      <Feedback {...action} />
    </form>
    <EmailChange />
  </>
}

function deviceName({ user_agent }: Session, fallback: string) {
  return [user_agent.browser, user_agent.os].filter((label) => label && label !== 'Unknown').join(' · ') || fallback
}

const loadSessions = (signal: AbortSignal) => get<{ sessions: Session[] }>('/auth/sessions', signal)

export function Security() {
  const { t, locale } = useI18n()
  const { signOut } = useAuth()
  const sessions = useResource(loadSessions)
  const [selected, setSelected] = useState<Session>()
  const password = useAction()
  const revoke = useAction()

  function endSession() {
    clearCsrfToken()
    signOut()
  }

  return <>
    <form className="space-y-4" onSubmit={(event) => {
      const values = fields(event)
      void password.run(async () => {
        await write('/auth/password', 'PUT', values)
        endSession()
      })
    }}>
      <h3 className="type-h4">{t('settings.changePassword')}</h3>
      <p className="type-body-sm text-ink-2">{t('settings.passwordHint')}</p>
      <fieldset className="grid min-w-0 gap-4" disabled={password.busy}>
        <PasswordInput name="current_password" label={t('settings.password')} autoComplete="current-password" required />
        <PasswordInput name="new_password" label={t('settings.newPassword')} minLength={10} maxLength={128}
          hint={t('settings.passwordRules')} autoComplete="new-password" required />
        <PasswordInput name="new_password_confirm" label={t('auth.register.field.password_confirm')}
          minLength={10} maxLength={128} autoComplete="new-password" required />
      </fieldset>
      <Feedback {...password} />
      <Button type="submit" loading={password.busy}>{t('settings.changePassword')}</Button>
    </form>
    <section className="space-y-4 border-t border-border pt-5">
      <h3 className="type-h4">{t('settings.sessions')}</h3>
      {!sessions.data ? <LoadState {...sessions} /> : <ul className="divide-y divide-border">
        {sessions.data.sessions.map((session) => <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 wrap-anywhere">
            <p className="type-body-sm font-medium">{deviceName(session, t('settings.device'))}</p>
            {session.current && <p className="type-caption text-teal-500">{t('settings.current')}</p>}
            <p className="type-caption text-ink-muted">
              {[session.ip_truncated, formatDate(session.last_seen_at, locale)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <Button variant="secondary" onClick={() => { revoke.clear(); setSelected(session) }}>
            {t(session.current ? 'settings.logout' : 'settings.revoke')}
          </Button>
        </li>)}
      </ul>}
    </section>
    {selected && <Modal open onClose={() => { if (!revoke.busy) setSelected(undefined) }}
      title={t(selected.current ? 'settings.logout' : 'settings.revoke')}>
      <div className="space-y-4">
        <p>{t('settings.endDevice', { device: deviceName(selected, t('settings.device')) })}</p>
        <Feedback {...revoke} />
        <Button variant="destructive" loading={revoke.busy} onClick={() => void revoke.run(async () => {
          await write('/auth/sessions/' + encodeURIComponent(selected.id), 'DELETE')
          setSelected(undefined)
          if (selected.current) endSession()
          else sessions.retry()
        })}>{t('settings.confirm')}</Button>
      </div>
    </Modal>}
  </>
}
