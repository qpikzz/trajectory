import { BrandLogo, Card, EmptyState } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'

export function AdminPlaceholderPage() {
  const { t } = useI18n()

  return (
    <div className="study-admin min-h-screen bg-bg-base text-ink">
      <header className="flex items-center gap-4 border-b border-border-subtle bg-surface px-4 py-3 md:px-8">
        <BrandLogo size="sm" />
        <span className="type-caption text-ink-muted">
          {t('app.sections.admin')}
        </span>
      </header>
      <main className="mx-auto max-w-dashboard p-4 md:p-8">
        <Card className="study-page study-panel study-placeholder">
          <EmptyState
            title={t('app.sections.admin')}
            description={t('app.placeholder.description')}
            titleLevel="h1"
          />
        </Card>
      </main>
    </div>
  )
}
