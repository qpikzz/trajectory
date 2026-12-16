import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Modal, ProgressBar } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { getGuide, guideEvidenceChanged, writeGuide, type GuideState, type GuideStepId } from './guide-api'

const destinations: Partial<Record<GuideStepId, string>> = {
  mentor_chat: '/chat',
  first_message: '/chat',
  plan: '/plan',
  schedule: '/schedule',
  storage: '/storage',
  notes: '/notes',
  progress: '/progress',
  settings: '/settings',
  create_note: '/notes',
  open_profile: '/profile',
  open_settings: '/settings',
}

const routeSteps: Record<string, GuideStepId[]> = {
  '/plan': ['plan'],
  '/schedule': ['schedule'],
  '/storage': ['storage'],
  '/notes': ['notes'],
  '/progress': ['progress'],
  '/settings': ['settings', 'open_settings'],
  '/profile': ['open_profile'],
}

function active(state: GuideState) {
  return !state.dismissed && (state.status === 'in_progress' || state.status === 'completed')
}

function mergeEvidence(previous: GuideState | undefined, incoming: GuideState): GuideState {
  if (!previous || previous.guide_version !== incoming.guide_version || !active(incoming)) return incoming
  const confirmed = new Map(previous.steps.filter((step) => step.status === 'confirmed')
    .map((step) => [step.step_id, step]))
  return {
    ...incoming,
    status: previous.status === 'completed' ? previous.status : incoming.status,
    phase: previous.phase === 'actions' ? previous.phase : incoming.phase,
    steps: incoming.steps.map((step) => step.status === 'confirmed' ? step : confirmed.get(step.step_id) ?? step),
  }
}

function guideError(error: unknown) {
  if (error instanceof ApiError && error.status === 429) return 'guide.errors.limit'
  if (error instanceof TypeError && !navigator.onLine) return 'guide.errors.offline'
  return 'guide.errors.request'
}

function visibleTarget(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find((element) =>
    element.getClientRects().length > 0
    && getComputedStyle(element).visibility === 'visible'
    && !element.closest('[hidden], [inert], [aria-hidden="true"]'))
}

function StepSpotlight({ selector }: { selector: string }) {
  const { t } = useI18n()
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {

    let highlighted: HTMLElement | undefined
    const update = () => {
      const current = visibleTarget(selector)
      if (current !== highlighted) {
        highlighted?.classList.remove('guide-target')
        current?.classList.add('guide-target')
        highlighted = current
      }
      setUnavailable(!current)
    }
    const observer = new MutationObserver(update)
    update()
    observer.observe(document.querySelector('[data-guide-shell]') ?? document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'inert', 'aria-hidden', 'class'],
    })
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      highlighted?.classList.remove('guide-target')
    }
  }, [selector])

  return unavailable ? <p role="status" className="type-caption text-ink-2">{t('guide.targetUnavailable')}</p> : null
}

function ChatStartStep() {
  const { t } = useI18n()
  return <p className="type-body-sm text-ink-2">{t('guide.tour.example')}</p>
}

export function GuideExperience({
  pathname,
  onNavigate,
}: {
  pathname: string
  onNavigate: (path: string) => boolean
}) {
  const { t } = useI18n()
  const [state, setState] = useState<GuideState>()
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const [replaying, setReplaying] = useState(false)
  const [index, setIndex] = useState<number>()
  const operation = useRef(false)
  const revision = useRef(0)
  const returnFocus = useRef<HTMLElement | null>(null)
  const coachTitle = useRef<HTMLHeadingElement>(null)
  const explicitPage = pathname === '/guide' || pathname === '/settings'
  const hasState = Boolean(state)
  const engaged = Boolean(state && active(state))
  const hasPendingDomainEvidence = state?.steps.some((step) => step.status === 'pending'
    && ['mentor_chat', 'first_message', 'create_note'].includes(step.step_id))
  const route = routeSteps[pathname]
  const hasPendingRoute = Boolean(route && state?.steps.some((step) =>
    route.includes(step.step_id) && step.status === 'pending'))

  useEffect(() => {
    if (hasState) return
    const controller = new AbortController()
    void getGuide(controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setState(result)
        setTourOpen(result.status === 'in_progress' && !result.dismissed)
      }
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(guideError(failure))
    })
    return () => controller.abort()
  }, [hasState, attempt])

  useEffect(() => {
    if (!engaged || !hasPendingRoute || busy) return
    const controller = new AbortController()
    const issuedRevision = revision.current
    const confirmVisibleSection = () => {
      if (!visibleTarget(`[data-guide-section="${pathname}"] h1`)) return
      observer.disconnect()
      void writeGuide('route-open', { path: pathname }, controller.signal).then((result) => {
        if (!controller.signal.aborted && !operation.current && revision.current === issuedRevision) {
          setState((previous) => mergeEvidence(previous, result))
          setError(undefined)
        }
      }).catch((failure) => {
        if (!controller.signal.aborted && !operation.current) setError(guideError(failure))
      })
    }
    const observer = new MutationObserver(confirmVisibleSection)
    observer.observe(document.querySelector('[data-guide-shell]') ?? document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'inert', 'aria-hidden', 'class'],
    })
    confirmVisibleSection()
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [engaged, hasPendingRoute, pathname, busy, attempt])

  useEffect(() => {
    if (!engaged || !hasPendingDomainEvidence) return
    let controller: AbortController | undefined
    const refresh = () => {
      if (operation.current) return
      controller?.abort()
      const current = new AbortController()
      const issuedRevision = revision.current
      controller = current
      void getGuide(current.signal).then((result) => {
        if (!current.signal.aborted && !operation.current && revision.current === issuedRevision) {
          setState((previous) => mergeEvidence(previous, result))
        }
      }).catch(() => undefined)
    }
    window.addEventListener(guideEvidenceChanged, refresh)
    return () => {
      window.removeEventListener(guideEvidenceChanged, refresh)
      controller?.abort()
    }
  }, [engaged, hasPendingDomainEvidence])

  const run = useCallback(async (action: 'start' | 'skip' | 'restart' | 'dismiss') => {
    if (operation.current) return
    operation.current = true
    revision.current += 1
    const fromWelcome = state?.status === 'not_started' && !state.dismissed && action !== 'restart'
    if (action === 'restart' && document.activeElement instanceof HTMLElement) {
      returnFocus.current = document.activeElement
    }
    setBusy(true)
    setError(undefined)
    try {
      let replay = false
      if (action === 'skip' && state) {
        await writeGuide('skip', { guide_version: state.guide_version })
        setState({ ...state, status: 'skipped' })
      } else {
        const updated = await writeGuide(action)
        setState(updated)
        replay = action === 'restart' && updated.status === 'completed'
      }
      setTourOpen(action === 'start' || action === 'restart')
      setReplaying(replay)
      setIndex(action === 'start' || action === 'restart' ? 0 : undefined)
      window.requestAnimationFrame(() => {
        if (action === 'start' || action === 'restart') coachTitle.current?.focus()
        else if (returnFocus.current?.isConnected) returnFocus.current.focus()
        else if (!fromWelcome) document.getElementById('main-content')?.focus()
      })
    } catch (failure) {
      setError(guideError(failure))
    } finally {
      operation.current = false
      setBusy(false)
    }
  }, [state])

  const close = useCallback(() => { void run('dismiss') }, [run])
  const running = engaged && (tourOpen || pathname === '/guide' || state?.status === 'in_progress')
  const showWelcome = state?.status === 'not_started' && !state.dismissed &&
    (pathname === '/' || pathname === '/guide')
  const steps = state?.steps.filter((step) => step.kind === 'tour') ?? []
  const pendingIndex = steps.findIndex((step) => step.status === 'pending')
  const shownIndex = index ?? (pendingIndex < 0 ? 0 : pendingIndex)
  const step = steps[shownIndex]
  const lastStep = shownIndex === steps.length - 1
  const returnToPending = lastStep && pendingIndex >= 0 && pendingIndex < shownIndex
  const destination = step && destinations[step.step_id]
  const confirmCount = steps.filter((entry) => entry.status === 'confirmed').length
  const onDestination = pathname === destination
  const showCompletion = state?.status === 'completed' && !replaying
  const destinationTarget = step?.step_id === 'first_message'
    ? '[data-guide-target="message"], [data-guide-target="chat-picker"]'
    : step?.step_id === 'mentor_chat'
      ? '[data-guide-target="mentor"], [data-guide-target="chat-picker"]'
      : `[data-guide-section="${destination}"] h1`
  const CoachHeading = pathname === '/guide' ? 'h1' : 'h2'

  const next = () => {
    if (returnToPending) setIndex(pendingIndex)
    else if (!lastStep) setIndex(shownIndex + 1)
    else setReplaying(false)
  }

  const action = () => {
    if (!destination) return
    if (!onDestination) {
      onNavigate(destination)
      return
    }
    const target = visibleTarget(destinationTarget)
    if (target?.dataset.guideTarget === 'chat-picker') {
      onNavigate('/chat')
      return
    }
    if (target && !target.matches('button, input, textarea, a[href]')) {
      target.tabIndex = -1
    }
    const destinationFocus = target ?? document.getElementById('main-content')
    destinationFocus?.focus()
    if (hasPendingRoute) setAttempt((value) => value + 1)
  }

  return (
    <>
      {pathname === '/settings' ? (
        <header data-guide-section="/settings" className="settings-title flex flex-wrap items-center justify-between gap-3">
          <h1 className="type-h2">{t('app.sections.settings')}</h1>
          <Button variant="secondary" disabled={!state || busy}
            onClick={() => void run('restart')}>
            {t('guide.restart')}
          </Button>
        </header>
      ) : null}
      {pathname === '/guide' && !running && !showWelcome ? (
        <section className="mb-5 rounded-md border border-border-subtle bg-surface p-4">
          <h1 className="type-h2">{t('guide.title')}</h1>
          {state ? (
            <Button className="mt-3" variant="secondary" loading={busy} onClick={() => void run('restart')}>
              {t('guide.restart')}
            </Button>
          ) : !error ? <p role="status">{t('common.states.loading')}</p> : null}
        </section>
      ) : null}
      <Modal open={Boolean(showWelcome)} title={t('guide.title')} onClose={close}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => void run('skip')}>{t('guide.skip')}</Button>
            <Button disabled={busy} onClick={() => void run('start')}>{t('guide.start')}</Button>
          </>
        }>
        <p>{t('guide.welcome')}</p>
        <p className="mt-3 type-body-sm">{t('guide.tour.groups')}</p>
        {error ? <p role="alert" className="mt-2 text-error">{t(error)}</p> : null}
      </Modal>
      {running && state ? (
        <section aria-label={t('guide.title')}
          className="guide-coach grid min-w-0 gap-3 p-4 md:px-5"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !busy) close()
          }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CoachHeading tabIndex={-1} ref={coachTitle} className="type-h4">{t('guide.title')}</CoachHeading>
            <Button variant="ghost" disabled={busy} onClick={close}>{t('guide.close')}</Button>
          </div>
          <div className="grid gap-1">
            <ProgressBar value={confirmCount} max={steps.length} label={t('guide.title')} showValue={false} />
            <p role="status" className="type-caption text-ink-2">
              {t('guide.progress', { current: confirmCount, total: steps.length })}
            </p>
          </div>
          {showCompletion ? (
            <>
              <p className="type-body font-semibold">{t('guide.complete')}</p>
              <ul className="grid gap-2 type-body-sm text-ink-2">
                {state.steps.filter((entry) => entry.kind === 'action').map((entry) => {
                  const path = destinations[entry.step_id]
                  const title = t('guide.steps.' + entry.step_id + '.title')
                  return (
                    <li key={entry.step_id} className="flex flex-wrap items-center gap-x-3">
                      {path ? (
                        <Button variant="ghost" size="sm" onClick={() => onNavigate(path)}>{title}</Button>
                      ) : <span className="px-3">{title}</span>}
                      <span>{t(path || entry.status === 'confirmed' ? 'guide.' + entry.status : 'guide.unavailable')}</span>
                    </li>
                  )
                })}
              </ul>
            </>
          ) : step ? (
            <>
              <h3 aria-live="polite" className="type-h4">{t('guide.steps.' + step.step_id + '.title')}</h3>
              <p className="type-caption text-ink-2">{t('guide.' + step.status)}</p>
              <p className="type-body-sm text-ink-2">{t('guide.steps.' + step.step_id + '.description')}</p>
              {step.step_id === 'first_message' ? <ChatStartStep /> : null}
              {destination ? <StepSpotlight selector={
                onDestination ? destinationTarget : `nav a[href="${destination}"]`
              } /> : null}
              <div className="flex flex-wrap gap-2">
                {destination ? <Button disabled={busy} onClick={action}>{t('guide.openTarget')}</Button> : null}
                <Button variant="ghost" disabled={busy || shownIndex === 0}
                  onClick={() => setIndex(shownIndex - 1)}>{t('guide.back')}</Button>
                {!lastStep || returnToPending || replaying ? (
                  <Button variant="ghost" disabled={busy} onClick={next}>
                    {t(returnToPending ? 'guide.resumePending' : lastStep ? 'guide.finishReplay' : 'guide.next')}
                  </Button>
                ) : null}
                <Button variant="ghost" disabled={busy} onClick={() => void run('skip')}>{t('guide.skip')}</Button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      {error && !showWelcome && (explicitPage || running) ? (
        <div className="mb-4">
          <p role="alert" className="text-error">{t(error)}</p>
          <Button variant="secondary" onClick={() => {
            setError(undefined)
            setAttempt((value) => value + 1)
          }}>{t('common.actions.retry')}</Button>
        </div>
      ) : null}
    </>
  )
}
