import { useState, type ReactNode } from 'react'
import {
  Button,
  Card,
  Checkbox,
  Chip,
  EmptyState,
  GlassCard,
  Input,
  Modal,
  PasswordInput,
  ProgressBar,
  Skeleton,
  ThemeToggle,
  useToast,
} from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'

const colorTokens = [
  'bg-bg-base',
  'bg-bg-raised',
  'bg-surface',
  'bg-teal-100',
  'bg-teal-500',
  'bg-teal-600',
  'bg-coral-100',
  'bg-coral-500',
  'bg-coral-600',
  'bg-slate-100',
  'bg-slate-300',
  'bg-slate-500',
  'bg-purple-500',
  'bg-green-500',
  'bg-amber-500',
  'bg-coin',
  'bg-success',
  'bg-warning',
  'bg-error',
  'bg-track',
]

const typographySamples = [
  'type-display',
  'type-h1',
  'type-h2',
  'type-h3',
  'type-title',
  'type-stat',
  'type-body',
  'type-body-sm',
  'type-button',
  'type-caption',
  'type-mono',
]

function Section({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="type-h2 text-ink">{title}</h2>
      {children}
    </section>
  )
}

export function UiKitPage() {
  const { t } = useI18n()
  const { showToast } = useToast()
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedChips, setSelectedChips] = useState<string[]>(['biology'])

  const toggleChip = (id: string) => {
    setSelectedChips((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    )
  }

  return (
    <main className="min-h-screen bg-bg-base px-4 py-10 text-ink md:px-8">
      <div className="mx-auto flex max-w-dashboard flex-col gap-10">
        <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex flex-col gap-2">
            <h1 className="type-h1">{t('common.uiKit.title')}</h1>
            <p className="max-w-reading type-body text-ink-2">
              {t('common.uiKit.description')}
            </p>
          </div>
          <ThemeToggle />
        </header>

        <Section title={t('common.uiKit.sections.typography')}>
          <div className="flex flex-col gap-4 rounded-md bg-surface p-6 shadow-1">
            {typographySamples.map((sample) => (
              <p key={sample} className={sample}>
                {t('common.uiKit.title')} — {sample}
              </p>
            ))}
          </div>
        </Section>

        <Section title={t('common.uiKit.sections.colors')}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {colorTokens.map((token) => (
              <div
                key={token}
                className="flex flex-col gap-2 rounded-md border border-border-subtle p-2"
              >
                <div className={`h-10 rounded-sm border border-border ${token}`} />
                <span className="type-caption text-ink-2">{token}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title={t('common.uiKit.sections.brand')}>
          <div className="grid gap-6 rounded-md bg-surface p-6 shadow-1 md:grid-cols-3">
            <figure className="flex flex-col gap-3">
              <img
                src="/brand/logo-full.svg"
                alt={t('common.brand.name')}
                className="h-10 w-auto self-start"
              />
              <figcaption className="type-caption text-ink-muted">
                {t('common.uiKit.brand.fullLogo')}
              </figcaption>
            </figure>
            <figure className="flex flex-col gap-3">
              <img
                src="/brand/logo-icon.svg"
                alt=""
                aria-hidden="true"
                className="h-12 w-12 self-start"
              />
              <figcaption className="type-caption text-ink-muted">
                {t('common.uiKit.brand.icon')}
              </figcaption>
            </figure>
            <figure className="flex flex-col gap-3">
              <img
                src="/brand/logo-mono-light.svg"
                alt=""
                aria-hidden="true"
                className="h-12 w-12 self-start rounded-sm bg-teal-700 p-1"
              />
              <figcaption className="type-caption text-ink-muted">
                {t('common.uiKit.brand.darkIcon')}
              </figcaption>
            </figure>
            <p className="type-body-sm text-ink-2 md:col-span-3">
              {t('common.uiKit.brand.placeholderNote')}
            </p>
          </div>
        </Section>

        <Section title={t('common.uiKit.sections.buttons')}>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary">
              {t('common.uiKit.buttons.primary')}
            </Button>
            <Button variant="secondary">
              {t('common.uiKit.buttons.secondary')}
            </Button>
            <Button variant="accent">
              {t('common.uiKit.buttons.accent')}
            </Button>
            <Button variant="ghost">
              {t('common.uiKit.buttons.ghost')}
            </Button>
            <Button variant="destructive">
              {t('common.uiKit.buttons.destructive')}
            </Button>
            <Button loading>{t('common.uiKit.buttons.loading')}</Button>
            <Button disabled>{t('common.uiKit.buttons.disabled')}</Button>
            <Button size="sm">
              {t('common.uiKit.buttons.primary')}
            </Button>
            <Button size="lg">
              {t('common.uiKit.buttons.primary')}
            </Button>
          </div>
        </Section>

        <Section title={t('common.uiKit.sections.forms')}>
          <div className="grid gap-6 rounded-md bg-surface p-6 shadow-1 md:grid-cols-2">
            <Input
              label={t('common.uiKit.fields.name')}
              placeholder={t('common.uiKit.fields.namePlaceholder')}
            />
            <Input
              label={t('common.uiKit.fields.email')}
              type="email"
              error={t('common.states.required')}
            />
            <PasswordInput label={t('common.uiKit.fields.password')} />
            <PasswordInput label={t('common.uiKit.fields.passwordConfirm')} />
            <Checkbox label={t('common.uiKit.fields.remember')} />
            <div className="flex flex-col gap-2">
              <span className="type-caption text-ink-muted">
                {t('common.uiKit.fields.interest')}
              </span>
              <div className="flex flex-wrap gap-2">
                {(['biology', 'math', 'history'] as const).map((chip) => (
                  <Chip
                    key={chip}
                    selected={selectedChips.includes(chip)}
                    onClick={() => toggleChip(chip)}
                  >
                    {t(`common.uiKit.fields.chip${chip.charAt(0).toUpperCase()}${chip.slice(1)}`)}
                  </Chip>
                ))}
              </div>
            </div>
          </div>
        </Section>

        <Section title={t('common.uiKit.sections.cards')}>
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <h3 className="type-title text-ink">
                {t('common.uiKit.cards.cardTitle')}
              </h3>
              <p className="mt-2 type-body-sm text-ink-2">
                {t('common.uiKit.cards.cardBody')}
              </p>
            </Card>
            <GlassCard>
              <h3 className="type-title text-ink">
                {t('common.uiKit.cards.glassTitle')}
              </h3>
              <p className="mt-2 type-body-sm text-ink-2">
                {t('common.uiKit.cards.glassBody')}
              </p>
            </GlassCard>
          </div>
        </Section>

        <Section title={t('common.uiKit.sections.feedback')}>
          <div className="flex flex-col gap-6 rounded-md bg-surface p-6 shadow-1">
            <ProgressBar
              value={60}
              label={t('common.uiKit.feedback.progress')}
            />
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                onClick={() =>
                  showToast(t('common.uiKit.feedback.toastMessage'))
                }
              >
                {t('common.uiKit.feedback.showToast')}
              </Button>
              <Button onClick={() => setModalOpen(true)}>
                {t('common.uiKit.feedback.openModal')}
              </Button>
            </div>
          </div>
        </Section>

        <Section title={t('common.uiKit.sections.states')}>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex flex-col gap-3 rounded-md bg-surface p-6 shadow-1">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton />
              <Skeleton className="h-24" />
            </div>
            <Card>
              <EmptyState
                title={t('common.uiKit.statesText.emptyTitle')}
                description={t('common.uiKit.statesText.emptyBody')}
                action={
                  <Button size="sm">
                    {t('common.uiKit.statesText.emptyAction')}
                  </Button>
                }
              />
            </Card>
          </div>
        </Section>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('common.uiKit.feedback.modalTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('common.uiKit.feedback.modalCancel')}
            </Button>
            <Button onClick={() => setModalOpen(false)}>
              {t('common.uiKit.feedback.modalConfirm')}
            </Button>
          </>
        }
      >
        {t('common.uiKit.feedback.modalBody')}
      </Modal>
    </main>
  )
}
