import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { scheduleError, writeRecord, type Versioned } from './api'

const fieldClass = 'focus-ring w-full rounded-sm border border-border bg-bg-raised px-3 py-2 type-body-sm text-ink'

export function Field({ label, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="min-w-0 space-y-1">
    <span className="block type-caption text-ink-2">{label}</span>
    <input className={fieldClass} {...input} />
  </label>
}

export function SelectField({ label, ...select }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return <label className="min-w-0 space-y-1">
    <span className="block type-caption text-ink-2">{label}</span>
    <select className={fieldClass} {...select} />
  </label>
}

export function ManualForm({
  path, record, method, children, payload, onSaved, onCancel,
}: {
  path: string
  record?: Versioned
  method?: string
  children: ReactNode
  payload: (values: FormData) => object
  onSaved: () => void
  onCancel?: () => void
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    await save(payload(new FormData(form)), method, form)
  }

  async function save(body?: object, operation?: string, form?: HTMLFormElement) {
    setBusy(true)
    setError('')
    try {
      await writeRecord(path, body, record, operation)
      form?.reset()
      onSaved()
    } catch (failure) {
      setError(scheduleError(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">{children}</fieldset>
      {error && <p role="alert" className="type-body-sm text-error">{t(error)}</p>}
      {confirmDelete && <p role="status" className="type-body-sm text-ink">{t('schedule.confirmDelete')}</p>}
      <div className="flex flex-wrap gap-2">
        {confirmDelete ? (
          <Button variant="destructive" size="sm" loading={busy} onClick={() => void save(undefined, 'DELETE')}>
            {t('schedule.delete')}
          </Button>
        ) : (
          <Button type="submit" size="sm" loading={busy}>{t(record ? 'schedule.save' : 'schedule.add')}</Button>
        )}
        {record && !confirmDelete && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDelete(true)}>
          {t('schedule.delete')}
        </Button>}
        {(onCancel || confirmDelete) && <Button variant="ghost" size="sm" disabled={busy}
          onClick={() => confirmDelete ? setConfirmDelete(false) : onCancel?.()}>
          {t('schedule.cancel')}
        </Button>}
      </div>
    </form>
  )
}
