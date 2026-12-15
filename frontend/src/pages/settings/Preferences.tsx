import { useState } from 'react'
import { Button, Input } from '../../components/ui'
import { supportedLocales, translate } from '../../i18n/catalog'
import { useI18n } from '../../i18n/useI18n'
import { themeModes } from '../../theme/theme-storage'
import { useTheme } from '../../theme/useTheme'
import { get, useAction, useResource, write, type Preferences } from './api'
import { Feedback, LoadState } from './Feedback'

const load = (signal: AbortSignal) => get<Preferences>('/settings/me', signal)
const tones = ['supportive', 'motivational', 'factual']
const studyTimes = ['lt_1h', 'h1_2', 'h3_4', 'h5_6', 'h7_8', 'h8_plus']
const zones = typeof Intl.supportedValuesOf === 'function' ? ['UTC', ...Intl.supportedValuesOf('timeZone')] : []
const selectStyle = 'focus-ring h-12 w-full rounded-sm border border-border bg-surface px-3 type-body text-ink'

export function Personalization() {
  const resource = useResource(load)
  return resource.data ? <Editor initial={resource.data} /> : <LoadState {...resource} />
}

function Editor({ initial }: { initial: Preferences }) {
  const { t, setLocale } = useI18n()
  const { setMode } = useTheme()
  const [saved, setSaved] = useState(initial)
  const [values, setValues] = useState(initial)
  const action = useAction()

  function change(field: keyof Preferences, value: string) {
    action.clear()
    setValues((current) => ({ ...current, [field]: value }))
  }

  const changes = Object.fromEntries((['theme', 'locale', 'timezone', 'tone', 'study_time'] as const)
    .filter((name) => values[name] !== saved[name])
    .map((name) => [name, values[name]]))

  return (
    <form className="space-y-5" onSubmit={(event) => {
      event.preventDefault()
      void action.run(async () => {
        const updated = await write<Preferences>('/settings/me', 'PATCH', changes)
        setSaved(updated)
        setValues(updated)
        if ('theme' in changes) setMode(updated.theme)
        if ('locale' in changes) setLocale(updated.locale)
      }, 'settings.saved')
    }}>
      <fieldset disabled={action.busy} className="grid min-w-0 gap-4">
        <label className="grid gap-2 type-body-sm font-medium">
          {t('common.labels.theme')}
          <select className={selectStyle} value={values.theme} onChange={(e) => change('theme', e.target.value)}>
            {themeModes.map((mode) => <option key={mode} value={mode}>{t('common.labels.' + mode)}</option>)}
          </select>
        </label>
        <label className="grid gap-2 type-body-sm font-medium">
          {t('common.labels.language')}
          <select className={selectStyle} value={values.locale} onChange={(e) => change('locale', e.target.value)}>
            {supportedLocales.map((locale) => <option key={locale} value={locale} lang={locale}>
              {translate(locale, 'common.labels.languageName')}
            </option>)}
          </select>
        </label>
        <Input label={t('settings.timezone')} value={values.timezone} list="iana-timezones" maxLength={64}
          onChange={(e) => change('timezone', e.target.value)} required />
        <datalist id="iana-timezones">{zones.map((zone) => <option key={zone} value={zone} />)}</datalist>
        <h3 className="border-t border-border pt-5 type-h4">{t('settings.mentor')}</h3>
        {(['tone', 'study_time'] as const).map((field) => (
          <label key={field} className="grid gap-2 type-body-sm font-medium">
            {t('settings.' + field)}
            <select className={selectStyle} value={values[field] ?? ''} onChange={(e) => change(field, e.target.value)}>
              {!saved[field] && <option value="" disabled>{t('settings.unset')}</option>}
              {(field === 'tone' ? tones : studyTimes).map((value) => <option key={value} value={value}>
                {t('onboarding.' + field + '.' + value)}
              </option>)}
            </select>
          </label>
        ))}
      </fieldset>
      <Feedback {...action} />
      <Button type="submit" disabled={!Object.keys(changes).length} loading={action.busy}>{t('profile.save')}</Button>
    </form>
  )
}
