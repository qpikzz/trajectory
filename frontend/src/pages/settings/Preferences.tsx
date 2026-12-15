import { useId, useRef, useState } from 'react'
import { Button, Input } from '../../components/ui'
import { isLocale, supportedLocales, translate } from '../../i18n/catalog'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { isThemeMode, themeModes } from '../../theme/theme-storage'
import { useTheme } from '../../theme/useTheme'
import { get, useAction, useResource, write, type Preferences } from './api'
import { Feedback, LoadState } from './Feedback'

const fields = ['theme', 'locale', 'timezone', 'tone', 'study_time'] as const
const tones = ['supportive', 'motivational', 'factual']
const studyTimes = ['lt_1h', 'h1_2', 'h3_4', 'h5_6', 'h7_8', 'h8_plus']
const zones = typeof Intl.supportedValuesOf === 'function' ? ['UTC', ...Intl.supportedValuesOf('timeZone')] : []
const selectStyle = 'focus-ring h-12 min-w-0 w-full rounded-sm border border-border bg-surface px-3 type-body text-ink'

function checked(data: Preferences) {
  if (!isThemeMode(data?.theme) || !isLocale(data.locale)
    || typeof data.timezone !== 'string' || !data.timezone.trim()
    || (data.tone !== null && !tones.includes(data.tone))
    || (data.study_time !== null && !studyTimes.includes(data.study_time))) {
    throw new ApiError(200, 'INVALID_RESPONSE')
  }
  return data
}

const load = (signal: AbortSignal) => get<Preferences>('/settings/me', signal).then(checked)

export function Personalization() {
  const resource = useResource(load)
  return resource.data ? <Editor initial={resource.data} /> : <LoadState {...resource} />
}

function Editor({ initial }: { initial: Preferences }) {
  const { t, setLocale } = useI18n()
  const { setMode } = useTheme()
  const [saved, setSaved] = useState(initial)
  const [values, setValues] = useState(initial)
  const [invalidZone, setInvalidZone] = useState(false)
  const zone = useRef<HTMLInputElement>(null)
  const zoneList = useId()
  const action = useAction()

  function change(field: keyof Preferences, value: string) {
    action.clear()
    if (field === 'timezone') setInvalidZone(false)
    setValues((current) => ({ ...current, [field]: value }))
  }

  const changed = fields.filter((name) => values[name] !== saved[name])
  const dirty = changed.length > 0

  return (
    <form className="space-y-5" onSubmit={(event) => {
      event.preventDefault()
      if (!dirty) return
      if (changed.includes('timezone')) {
        try {
          new Intl.DateTimeFormat(undefined, { timeZone: values.timezone })
        } catch {
          setInvalidZone(true)
          zone.current?.focus()
          return
        }
      }
      void action.run(async () => {
        const changes = Object.fromEntries(changed.map((name) => [name, values[name]]))
        const updated = checked(await write<Preferences>('/settings/me', 'PATCH', changes))
        setSaved(updated)
        setValues(updated)
        if ('theme' in changes) setMode(updated.theme)
        if ('locale' in changes) setLocale(updated.locale)
      }, 'settings.saved')
    }}>
      <fieldset disabled={action.busy} className="grid min-w-0 gap-5">
        <fieldset className="min-w-0">
          <legend className="mb-2 type-body-sm font-medium">{t('common.labels.theme')}</legend>
          <div className="settings-themes">
            {themeModes.map((mode) => (
              <label key={mode} className="settings-theme" data-mode={mode}>
                <span className="settings-sample" aria-hidden="true"><i /><i /><i /></span>
                <span className="settings-choice">
                  <input type="radio" name="theme" value={mode} checked={values.theme === mode}
                    onChange={() => change('theme', mode)} />
                  {t('common.labels.' + mode)}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 type-caption text-ink-muted">{t('settings.appearanceHint')}</p>
        </fieldset>
        <div className="settings-fields">
          <label className="grid min-w-0 content-start gap-2 type-body-sm font-medium">
            {t('common.labels.language')}
            <select className={selectStyle} value={values.locale} onChange={(e) => change('locale', e.target.value)}>
              {supportedLocales.map((locale) => <option key={locale} value={locale} lang={locale}>
                {translate(locale, 'common.labels.languageName')}
              </option>)}
            </select>
          </label>
          <Input ref={zone} label={t('settings.timezone')} value={values.timezone} list={zoneList} maxLength={64}
            error={invalidZone ? t('settings.timezoneError') : undefined}
            containerClassName="min-w-0" className="min-w-0"
            onChange={(e) => change('timezone', e.target.value)} required />
          <datalist id={zoneList}>{zones.map((name) => <option key={name} value={name} />)}</datalist>
        </div>
        <h3 className="border-t border-border-subtle pt-5 type-h3">{t('settings.mentor')}</h3>
        <div className="settings-fields">
          {(['tone', 'study_time'] as const).map((field) => (
            <label key={field} className="grid min-w-0 gap-2 type-body-sm font-medium">
              {t('settings.' + field)}
              <select className={selectStyle} value={values[field] ?? ''} onChange={(e) => change(field, e.target.value)}>
                {!saved[field] && <option value="" disabled>{t('settings.unset')}</option>}
                {(field === 'tone' ? tones : studyTimes).map((value) => <option key={value} value={value}>
                  {t('onboarding.' + field + '.' + value)}
                </option>)}
              </select>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-5">
        <Button type="submit" disabled={!dirty} loading={action.busy}>{t('profile.save')}</Button>
        {dirty && <Button variant="ghost" disabled={action.busy} onClick={() => {
          action.clear()
          setInvalidZone(false)
          setValues(saved)
        }}>{t('settings.discard')}</Button>}
        <Feedback {...action} />
        {dirty && !action.message && !action.busy && !invalidZone &&
          <p role="status" className="type-caption text-ink-muted">{t('settings.pending')}</p>}
      </div>
    </form>
  )
}
