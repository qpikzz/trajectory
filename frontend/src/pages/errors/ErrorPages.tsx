import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { useRouter } from '../../router/useRouter'
import { ErrorPage } from './ErrorPage'

export function NotFoundPage() {
  const { t } = useI18n()
  const { navigate } = useRouter()

  return (
    <ErrorPage
      code={404}
      title={t('common.error.not_found')}
      description={t('app.errors.notFound.description')}
      action={
        <Button onClick={() => navigate('/')}>
          {t('common.actions.backHome')}
        </Button>
      }
    />
  )
}

export function ForbiddenPage() {
  const { t } = useI18n()
  const { navigate } = useRouter()

  return (
    <ErrorPage
      code={403}
      title={t('common.error.forbidden')}
      description={t('app.errors.forbidden.description')}
      action={
        <Button onClick={() => navigate('/')}>
          {t('common.actions.backHome')}
        </Button>
      }
    />
  )
}

export function ServerErrorPage() {
  const { t } = useI18n()

  return (
    <ErrorPage
      code={500}
      title={t('common.error.internal')}
      description={t('app.errors.server.description')}
      action={
        <Button onClick={() => window.location.reload()}>
          {t('common.actions.retry')}
        </Button>
      }
    />
  )
}
