import { useEffect, useState } from 'react'
import { Button, Card, EmptyState, ProgressBar, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { getAchievements, type AchievementCatalogItem, type AchievementProgress, type EarnedAchievement } from './api'

export function AchievementsPage() {
  const { t } = useI18n()
  const { navigate } = useRouter()
  const [state, setState] = useState<{ catalog: AchievementCatalogItem[]; earned: EarnedAchievement[]; progress: AchievementProgress; wallet: { balance: number } } | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    getAchievements(controller.signal).then(setState).catch((failure: unknown) => {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) setError(true)
    })
    return () => controller.abort()
  }, [])

  if (error) return <Card className="study-page study-panel"><EmptyState title={t('achievements.error.title')} description={t('achievements.error.description')} titleLevel="h1" /></Card>
  if (!state) return <div className="study-page space-y-5"><Skeleton className="h-20 w-full" /><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>

  const { progress } = state
  const levelStart = progress.next_level_xp === null ? progress.total_xp : Math.max(0, progress.next_level_xp - 100)
  const levelRange = progress.next_level_xp === null ? 1 : Math.max(1, progress.next_level_xp - levelStart)
  const levelValue = Math.min(levelRange, Math.max(0, progress.total_xp - levelStart))
  const earnedIds = new Set(state.earned.map((item) => item.achievement_id))
  return <div className="study-page space-y-5">
    <header className="study-heading"><h1 className="type-h1 text-ink">{t('app.sections.achievements')}</h1><p className="type-body-sm text-ink-2">{t('achievements.description')}</p></header>
    <section className="grid gap-4 md:grid-cols-2" aria-label={t('achievements.summary')}>
      <Card className="study-panel space-y-3"><div className="flex items-center justify-between"><h2 className="type-h3">{t('achievements.level', { level: progress.level })}</h2><span className="type-body-sm">{progress.total_xp} XP</span></div><ProgressBar value={levelValue} max={levelRange} label={t('achievements.progress')} /><p className="type-caption text-ink-2">{progress.next_level_xp === null ? t('achievements.maxLevel') : t('achievements.nextLevel', { xp: progress.next_level_xp })}</p></Card>
      <Card className="study-panel flex items-center justify-between"><div><h2 className="type-h3">{t('achievements.coins')}</h2><p className="type-body-sm text-ink-2">{t('achievements.coinsDescription')}</p></div><strong className="type-h2">{state.wallet.balance}</strong></Card>
    </section>
    <Card className="study-panel space-y-4"><h2 className="type-h2">{t('achievements.earnedTitle')}</h2>{state.earned.length === 0 ? <p className="type-body-sm text-ink-2">{t('achievements.empty')}</p> : <div className="grid gap-3 md:grid-cols-2">{state.earned.map((item) => <article key={item.id} className="rounded-sm border border-border p-4"><h3 className="type-h3">{item.icon_key} {t(item.title_key)}</h3><p className="type-caption text-ink-2">{new Date(item.earned_at).toLocaleDateString()}</p><p className="type-body-sm">{t('achievements.evidence', { type: item.evidence_type })}</p></article>)}</div>}</Card>
      <Card className="study-panel space-y-4"><div className="flex items-center justify-between gap-3"><h2 className="type-h2">{t('achievements.catalogTitle')}</h2><Button size="sm" variant="secondary" onClick={() => navigate('/profile')}>{t('achievements.showcase')}</Button></div><div className="grid gap-3 md:grid-cols-2">{state.catalog.map((item) => { const earned = earnedIds.has(item.id); return <article key={item.id} className="rounded-sm border border-border p-4"><h3 className="type-h3">{item.icon_key} {t(item.title_key)}</h3><p className="type-body-sm text-ink-2">{t(item.description_key)}</p><p className="type-caption">{earned ? t('achievements.earned') : t('achievements.locked')} · {t('achievements.reward', { coins: item.reward_coins })}</p></article> })}</div></Card>
  </div>
}
