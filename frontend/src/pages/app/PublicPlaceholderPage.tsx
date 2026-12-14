import { ErrorPage } from '../errors/ErrorPage'
import { useI18n } from '../../i18n/useI18n'

interface PublicPlaceholderPageProps {
  titleKey: string
  descriptionKey: string
}

export function PublicPlaceholderPage({
  titleKey,
  descriptionKey,
}: PublicPlaceholderPageProps) {
  const { t } = useI18n()

  return <ErrorPage title={t(titleKey)} description={t(descriptionKey)} />
}
