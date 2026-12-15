import { useState } from 'react'
import { Button, Card, Checkbox, EmptyState, Icon, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import {
  formatProfileDate,
  saveProfile,
  type EarnedAchievement,
  type Profile,
} from './api'
import { profileErrorKey } from './errors'
import { achievementTitle, showcaseLimit } from './visuals'

function sameOrder(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

export function ProfileShowcase({
  profile,
  achievements,
  loading = false,
  failed = false,
  onSaved,
}: {
  profile: Profile
  achievements: EarnedAchievement[]
  loading?: boolean
  failed?: boolean
  onSaved: (profile: Profile) => void
}) {
  const { t, locale } = useI18n()
  const [selected, setSelected] = useState<string[]>(profile.showcase.map((item) => item.achievement_id))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()
  const dirty = !sameOrder(selected, profile.showcase.map((item) => item.achievement_id))

  function toggle(id: string, checked: boolean) {
    setSaved(false)
    setError(undefined)
    setSelected((current) => {
      if (checked) return current.includes(id) || current.length >= showcaseLimit ? current : [...current, id]
      return current.filter((value) => value !== id)
    })
  }

  function move(index: number, offset: number) {
    setSelected((current) => {
      const next = [...current]
      const target = index + offset
      if (target < 0 || target >= next.length) return current
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    setSaved(false)
  }

  async function save() {
    if (!dirty || saving) return
    setSaving(true)
    setSaved(false)
    setError(undefined)
    try {
      const updated = await saveProfile({ showcase_achievement_ids: selected }, new AbortController().signal)
      setSelected(updated.showcase.map((item) => item.achievement_id))
      onSaved(updated)
      setSaved(true)
    } catch (failure) {
      setError(profileErrorKey(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="study-panel space-y-5 border border-border">
      <div>
        <h2 className="type-h3 text-ink">{t('profile.showcase.title')}</h2>
        <p className="mt-1 type-body-sm text-ink-2">{t('profile.showcase.description', { limit: showcaseLimit })}</p>
        <p className="mt-1 type-caption text-ink-muted">
          {t('profile.showcase.selected', { count: selected.length, limit: showcaseLimit })}
        </p>
      </div>
      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      ) : failed ? (
        <p role="alert" className="type-body-sm text-error">{t('profile.showcase.load_failed')}</p>
      ) : achievements.length === 0 ? (
        <EmptyState
          title={t('profile.showcase.empty_title')}
          description={t('profile.showcase.empty_description')}
        />
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {achievements.map((achievement) => {
              const checked = selected.includes(achievement.id)
              const earned = formatProfileDate(achievement.earned_at, locale)
              return (
                <li key={achievement.id}>
                  <Checkbox
                    label={achievementTitle(t, achievement.title_key)}
                    description={earned ? t('profile.showcase.earned', { date: earned }) : undefined}
                    checked={checked}
                    disabled={!checked && selected.length >= showcaseLimit}
                    onChange={(event) => toggle(achievement.id, event.target.checked)}
                  />
                </li>
              )
            })}
          </ul>
          {selected.length > 0 ? (
            <div className="space-y-2">
              <h3 className="type-body-sm font-medium text-ink">{t('profile.showcase.order_title')}</h3>
              <ol className="space-y-1">
                {selected.map((id, index) => {
                  const achievement = achievements.find((item) => item.id === id)
                  return (
                    <li key={id} className="flex items-center gap-2 rounded-sm border border-border px-3 py-1">
                      <span className="min-w-0 flex-1 type-body-sm text-ink">
                        <span className="text-ink-muted">{index + 1}. </span>
                        {achievement ? achievementTitle(t, achievement.title_key) : id}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('profile.showcase.move_up')}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <span className="rotate-180"><Icon name="chevronDown" size={16} /></span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('profile.showcase.move_down')}
                        disabled={index === selected.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <Icon name="chevronDown" size={16} />
                      </Button>
                    </li>
                  )
                })}
              </ol>
            </div>
          ) : null}
        </>
      )}
      {loading || failed ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void save()} disabled={!dirty} loading={saving}>{t('profile.save')}</Button>
          {saved ? <p role="status" className="type-body-sm text-ink">{t('profile.saved')}</p> : null}
          {error ? <p role="alert" className="type-body-sm text-error">{t(error)}</p> : null}
        </div>
      )}
    </Card>
  )
}
