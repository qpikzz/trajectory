import { Button } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'

export function Feedback({ failed, message }: { failed: boolean; message: string }) {
  const { t } = useI18n()
  return message ? (
    <p role={failed ? 'alert' : 'status'} className={failed ? 'type-body-sm text-error' : 'type-body-sm text-success'}>
      {t(message)}
    </p>
  ) : null
}

export function LoadState({ error, retry }: { error?: string; retry: () => void }) {
  const { t } = useI18n()
  return error ? (
    <div className="space-y-2">
      <Feedback failed message={error} />
      <Button variant="secondary" onClick={retry}>{t('common.actions.retry')}</Button>
    </div>
  ) : <p role="status">{t('common.states.loading')}</p>
}
