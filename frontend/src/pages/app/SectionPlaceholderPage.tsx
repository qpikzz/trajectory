import { Card, EmptyState } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'

interface SectionPlaceholderPageProps {
  titleKey: string
}

export function SectionPlaceholderPage({
  titleKey,
}: SectionPlaceholderPageProps) {
  const { t } = useI18n()

  return (
    <Card className="study-page study-panel study-placeholder">
      <EmptyState
        title={t(titleKey)}
        description={t('app.placeholder.description')}
        titleLevel="h1"
      />
    </Card>
  )
}
