import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import { clearCsrfToken } from '../../auth/api'
import type { AuthSnapshot } from '../../auth/types'
import type {
  OnboardingAnswers,
  OnboardingCatalogs,
  OnboardingState,
  OnboardingSummary,
} from '../../onboarding/types'
import { renderWithProviders } from '../../test/render'
import { OnboardingPage } from './OnboardingPage'

const incompleteAuth: AuthSnapshot = {
  status: 'authenticated',
  user: {
    id: 'user-1',
    username: 'student',
    displayName: 'Student',
    role: 'user',
    plan: 'free',
    onboardingCompleted: false,
  },
}

const emptyAnswers: OnboardingAnswers = {
  who_type: null,
  who_other: null,
  interest_area_ids: [],
  custom_interest: null,
  primary_interest_area_id: null,
  goal_text: null,
  goal_status: null,
  goal_source: null,
  study_time: null,
  study_status: null,
  study_comment: null,
  tone: null,
  extra_info: null,
}

const catalogs: OnboardingCatalogs = {
  interest_areas: [
    {
      id: 'math-id',
      slug: 'math',
      name_key: 'catalog.interest.math',
      group: 'stem',
      sort_order: 10,
    },
    {
      id: 'music-id',
      slug: 'music',
      name_key: 'catalog.interest.music',
      group: 'creative',
      sort_order: 200,
    },
  ],
  who_types: [
    { id: 'uni_first', name_key: 'onboarding.who.uni_first' },
    { id: 'other', name_key: 'onboarding.who.other' },
  ],
  study_times: [
    {
      id: 'lt_1h',
      label_key: 'onboarding.study_time.lt_1h',
      min_minutes: 15,
      max_minutes: 60,
      target_minutes: 45,
    },
    {
      id: 'h1_2',
      label_key: 'onboarding.study_time.h1_2',
      min_minutes: 61,
      max_minutes: 120,
      target_minutes: 90,
    },
  ],
  study_statuses: [
    { id: 'excellent', label_key: 'onboarding.study_status.excellent' },
    { id: 'ok', label_key: 'onboarding.study_status.ok' },
  ],
  tones: [
    { id: 'supportive', label_key: 'onboarding.tone.supportive' },
    { id: 'factual', label_key: 'onboarding.tone.factual' },
  ],
}

const summary: OnboardingSummary = {
  goal: { status: 'defined', text: 'Стать инженером', source: 'user' },
  interests: [
    {
      interest_area_id: 'math-id',
      slug: 'math',
      name_key: 'catalog.interest.math',
      is_primary: true,
    },
    {
      interest_area_id: 'custom-id',
      slug: 'custom:abc',
      name_key: null,
      is_primary: false,
      custom_text: 'Урбанистика',
    },
  ],
  primary_interest_area_id: 'math-id',
  study_time: 'h1_2',
  study_status: 'ok',
  tone: 'supportive',
  completed_at: '2026-12-04T10:00:00Z',
}

function makeState(overrides: Partial<OnboardingState> = {}): OnboardingState {
  return {
    status: 'in_progress',
    attempt: 1,
    current_step: 1,
    answers: { ...emptyAnswers },
    clarification_count: 0,
    can_complete: false,
    completed_at: null,
    last_restart_at: null,
    ...overrides,
  }
}

interface SetupOptions {
  initialState?: OnboardingState
  initialSummary?: OnboardingSummary | null
  complete?: boolean
  restart?: boolean
}

function mockApi({
  initialState = makeState(),
  initialSummary = null,
  complete = false,
  restart = false,
}: SetupOptions = {}) {
  let restarted = false
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/v1/auth/csrf') {
      return Response.json({ csrf_token: 'csrf-fixture' })
    }
    if (url === '/api/v1/onboarding/catalogs') {
      return Response.json(catalogs)
    }
    if (url === '/api/v1/onboarding/state') {
      return Response.json(restarted
        ? makeState({
            status: 'in_progress',
            current_step: 1,
            answers: { ...emptyAnswers, who_type: 'uni_first' },
          })
        : initialState)
    }
    if (url === '/api/v1/onboarding/summary' && initialSummary) {
      return Response.json(initialSummary)
    }
    if (url === '/api/v1/onboarding/answers') {
      const body = JSON.parse(init?.body as string) as { step: number }
      return Response.json({
        status: 'saved',
        current_step: Math.min(body.step + 1, 9),
        can_complete: false,
      })
    }
    if (url === '/api/v1/onboarding/complete' && complete) {
      return Response.json({
        status: 'completed',
        onboarding_completed_at: '2026-12-06T10:00:00Z',
      })
    }
    if (url === '/api/v1/onboarding/restart' && restart) {
      restarted = true
      return Response.json({
        status: 'in_progress',
        attempt: 2,
        last_restart_at: '2026-12-06T10:00:00Z',
      })
    }
    return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function setup(options: SetupOptions = {}) {
  const fetchMock = mockApi(options)
  renderWithProviders(<OnboardingPage />, {
    initialPath: '/onboarding',
    auth: incompleteAuth,
  })
  return fetchMock
}

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
})

describe('OnboardingPage', () => {
  it('resumes from the saved step and saves the next answer with CSRF', async () => {
    const fetchMock = setup({
      initialState: makeState({
        current_step: 5,
        answers: {
          ...emptyAnswers,
          who_type: 'uni_first',
          interest_area_ids: ['math-id'],
          primary_interest_area_id: 'math-id',
        },
      }),
    })

    expect(await screen.findByRole('heading', {
      name: 'Сколько времени в день вы готовы уделять учёбе?',
      level: 2,
    })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Далее' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: '1–2 часа' }))

    expect(await screen.findByRole('heading', {
      name: 'Как сейчас дела с учёбой?',
      level: 2,
    })).toBeInTheDocument()
    const request = fetchMock.mock.calls.find(([url]) => url === '/api/v1/onboarding/answers')
    expect(JSON.parse(request?.[1]?.body as string)).toEqual({
      step: 5,
      data: { study_time: 'h1_2' },
    })
    expect(new Headers(request?.[1]?.headers).get('X-CSRF-Token')).toBe('csrf-fixture')
  })

  it('saves selected interests and opens the primary area step', async () => {
    const fetchMock = setup({
      initialState: makeState({ current_step: 2 }),
    })

    expect(await screen.findByRole('heading', { name: 'Области интересов', level: 2 }))
      .toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Математика' }))
    fireEvent.click(screen.getByRole('button', { name: 'Музыка' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))

    expect(await screen.findByRole('heading', { name: 'Главная область', level: 2 }))
      .toBeInTheDocument()
    const request = fetchMock.mock.calls.find(([url]) => url === '/api/v1/onboarding/answers')
    expect(JSON.parse(request?.[1]?.body as string)).toEqual({
      step: 2,
      data: { interest_area_ids: ['math-id', 'music-id'], custom_interest: null },
    })
  })

  it('removes a selected area from the summary and keeps the custom label', async () => {
    setup({
      initialState: makeState({ current_step: 2 }),
    })

    expect(await screen.findByRole('heading', { name: 'Области интересов', level: 2 }))
      .toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Математика' }))

    expect(screen.getByText('Выбрано 1 из 5')).toBeInTheDocument()
    expect(screen.getByLabelText('Другая область')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Убрать «Математика»' }))

    expect(screen.getByText('Выбрано 0 из 5')).toBeInTheDocument()
    expect(screen.getByText('Пока ничего не выбрано — отметьте подходящие области ниже.'))
      .toBeInTheDocument()
  })

  it('shows inline validation and does not save an empty required step', async () => {
    const fetchMock = setup({
      initialState: makeState({ current_step: 2 }),
    })

    expect(await screen.findByRole('heading', { name: 'Области интересов', level: 2 }))
      .toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Выберите хотя бы одну область.')
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/v1/onboarding/answers'))
      .toBe(false)
  })

  it('completes onboarding from the review screen', async () => {
    const fetchMock = setup({
      initialState: makeState({
        current_step: 9,
        can_complete: true,
        answers: {
          ...emptyAnswers,
          who_type: 'uni_first',
          interest_area_ids: ['math-id'],
          primary_interest_area_id: 'math-id',
          study_time: 'h1_2',
          study_status: 'ok',
          tone: 'supportive',
        },
      }),
      initialSummary: summary,
      complete: true,
    })

    expect(await screen.findByText('Проверьте ответы. Если всё верно, завершите анкету.'))
      .toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }))

    expect(await screen.findByText('Анкета завершена. Ответы можно изменить позже.'))
      .toBeInTheDocument()
    expect(screen.getByText('Урбанистика')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Перейти в приложение' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/v1/onboarding/complete'))
      .toBe(true)
  })

  it('restarts a completed attempt before editing an answer', async () => {
    const fetchMock = setup({
      initialState: makeState({
        status: 'completed',
        current_step: 9,
        can_complete: true,
        completed_at: '2026-12-04T10:00:00Z',
      }),
      initialSummary: summary,
      restart: true,
    })

    expect(await screen.findByText('Анкета завершена. Ответы можно изменить позже.'))
      .toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Изменить' })[0])

    expect(await screen.findByRole('heading', {
      name: 'Цель на 3–5 лет',
      level: 2,
    })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/v1/onboarding/restart'))
      .toBe(true)
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/v1/onboarding/state'))
      .toBe(true)
  })

  it('redirects an authenticated user with incomplete onboarding to the wizard', async () => {
    mockApi()
    window.history.replaceState(null, '', '/')

    renderWithProviders(<RouteView />, {
      initialPath: '/',
      auth: incompleteAuth,
    })

    expect(await screen.findByRole('heading', { name: 'Кто ты?', level: 2 }))
      .toBeInTheDocument()
    await waitFor(() => expect(window.location.pathname).toBe('/onboarding'))
  })
})
