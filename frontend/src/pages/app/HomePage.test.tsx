import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { translate } from '../../i18n/catalog'
import { renderWithProviders } from '../../test/render'
import { shiftDay } from '../schedule/dates'
import {
  DEFAULT_TIME_ZONE,
  todayInTimeZone,
  weekRange,
} from './home-api'
import { HomePage } from './HomePage'

const today = todayInTimeZone(DEFAULT_TIME_ZONE)
const week = weekRange(today)
const noteId = 'note-1'

function subject() {
  return { id: 'subject-1', name: 'Math', priority_weight: 1, version: 1 }
}

function plan() {
  return {
    plan_id: 'plan-1',
    version: 1,
    proposal_id: null,
    timezone: DEFAULT_TIME_ZONE,
    tasks: [
      {
        id: 'task-1',
        subject_id: 'subject-1',
        subject_name: 'Math',
        title: 'Lecture',
        estimated_minutes: 60,
        priority_score: 1,
        due_at: null,
        date: today,
        kind: 'study',
        status: 'todo',
        starts_at: today + 'T09:00:00+03:00',
        ends_at: today + 'T10:00:00+03:00',
        is_pinned: false,
        source: 'system',
        topic_id: null,
        actual_minutes: null,
        evidence_attempt_id: null,
        version: 1,
      },
    ],
    rest_windows: [
      {
        date: today,
        start: today + 'T12:00:00+03:00',
        end: today + 'T12:30:00+03:00',
      },
    ],
    unscheduled_tasks: [],
  }
}

function schedule() {
  const semester = {
    id: 'semester-1',
    version: 1,
    start_date: shiftDay(today, -30),
    end_date: shiftDay(today, 30),
    first_week_parity: 'odd',
  }
  return {
    timezone: DEFAULT_TIME_ZONE,
    today,
    semesters: [semester],
    patterns: [
      {
        id: 'pattern-1',
        version: 1,
        subject_id: 'subject-1',
        semester_id: semester.id,
        weekday: 1,
        start_time: '09:00',
        end_time: '10:30',
        parity: 'every',
        place: 'A-101',
        date: today,
        week_parity: 'odd',
        conflict: false,
      },
    ],
    deadlines: [
      {
        id: 'deadline-1',
        version: 1,
        subject_id: 'subject-1',
        title: 'Essay',
        local_due_at: shiftDay(today, 2) + 'T18:00',
        weight: 2,
      },
      {
        id: 'deadline-2',
        version: 1,
        subject_id: 'subject-1',
        title: 'Quiz',
        local_due_at: shiftDay(today, -1) + 'T18:00',
        weight: 1,
      },
    ],
  }
}

interface MockOptions {
  schedule?: () => Response
}

function mockHome({ schedule: scheduleResponse }: MockOptions = {}) {
  return vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost')
    const path = url.pathname
    if (path === '/api/v1/profile/me') {
      return Response.json({
        username: 'student',
        display_name: 'Student',
        avatar_id: 'avatar_1',
        privacy_mode: 'private',
        plan: 'free',
        plan_badge: null,
      })
    }
    if (path === '/api/v1/onboarding/summary') {
      return Response.json({
        goal: { status: 'defined', text: 'Become an engineer', source: 'user' },
        interests: [
          {
            interest_area_id: 'interest-1',
            slug: 'math',
            name_key: null,
            is_primary: true,
            custom_text: 'Mathematics',
          },
        ],
        primary_interest_area_id: 'interest-1',
        study_time: 'two_hours',
        study_status: 'ok',
        tone: 'supportive',
        completed_at: '2026-12-01T10:00:00Z',
      })
    }
    if (path === '/api/v1/llm/usage') {
      return Response.json({
        plan: 'free',
        reset_at: '2026-12-13T00:00:00Z',
        tokens_used: 600,
        tokens_limit: 1000,
        tokens_remaining: 400,
      })
    }
    if (path === '/api/v1/chats') {
      return Response.json({
        mentor_chat: { id: 'mentor-1', name_key: 'chat.mentor.name' },
        chats: [],
      })
    }
    if (path === '/api/v1/curriculum/subjects') {
      return Response.json({ subjects: [subject()], next_cursor: null })
    }
    if (path === '/api/v1/notes') {
      return Response.json({
        items: [
          {
            id: noteId,
            title: 'Lecture notes',
            parent_id: null,
            version: 1,
            updated_at: '2026-12-10T10:00:00Z',
            broken_links_count: 0,
          },
        ],
        next_cursor: null,
      })
    }
    if (path === '/api/v1/plan') {
      expect(url.searchParams.get('from')).toBe(week.start)
      expect(url.searchParams.get('to')).toBe(week.end)
      return Response.json(plan())
    }
    if (path === '/api/v1/schedule') {
      if (scheduleResponse) return scheduleResponse()
      return Response.json(schedule())
    }
    return new Response(null, { status: 404 })
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
})

describe('HomePage', () => {
  it('renders independent widgets with real data', async () => {
    vi.stubGlobal('fetch', mockHome())
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Welcome back, Student',
      }),
    ).toBeVisible()
    expect(screen.getByText('Your day')).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'Next step', level: 2 }),
    ).toBeVisible()
    expect(screen.getByText('Continue with your mentor')).toBeVisible()

    expect(await screen.findByText('Lecture')).toBeVisible()
    expect(screen.getByText(/09:00–10:00/)).toBeVisible()
    expect(screen.getByText(/60 minutes/)).toBeVisible()
    expect(screen.getByText('Essay')).toBeVisible()
    expect(screen.getByText('1 overdue deadline')).toBeVisible()
    expect(screen.getByText('12:00–12:30')).toBeVisible()

    expect(screen.getByText('400 of 1,000')).toBeVisible()
    expect(screen.getAllByText('—')).toHaveLength(3)
    expect(screen.getByText('No weekly completion data yet.')).toBeVisible()

    expect(await screen.findByText('Lecture notes')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      `/notes/${noteId}`,
    )

    expect(screen.getByText('Become an engineer')).toBeVisible()
    expect(screen.getByText('Mathematics')).toBeVisible()
    expect(screen.getByText('Free')).toBeVisible()

    expect(
      screen.getByRole('link', { name: 'Upload a file' }),
    ).toHaveAttribute('href', '/storage?upload=1')
    expect(
      screen.getByRole('link', { name: 'Knowledge check' }),
    ).toHaveAttribute('href', '/knowledge-check')
  })

  it('starts the next-step queue with onboarding and hides the day summary without data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    )
    renderWithProviders(<HomePage />, {
      locale: 'en',
      auth: {
        status: 'authenticated',
        user: {
          id: 'user-1',
          username: 'student',
          displayName: 'Student',
          role: 'user',
          plan: 'free',
          onboardingCompleted: false,
        },
      },
    })

    expect(await screen.findByText('Finish onboarding')).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Fill in onboarding' }),
    ).toHaveAttribute('href', '/onboarding')
    expect(screen.queryByText('Your day')).toBeNull()
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Welcome back, Student',
      }),
    ).toBeVisible()
  })

  it('keeps other widgets alive when one request fails and recovers on retry', async () => {
    let scheduleCalls = 0
    vi.stubGlobal(
      'fetch',
      mockHome({
        schedule: () => {
          scheduleCalls += 1
          return scheduleCalls === 1
            ? new Response(null, { status: 500 })
            : Response.json(schedule())
        },
      }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Lecture')).toBeVisible()
    expect(screen.getByText('Could not load deadlines.')).toBeVisible()
    expect(screen.getByText('Lecture notes')).toBeVisible()

    const todayCard = screen
      .getByRole('heading', { name: 'Today' })
      .closest('.rounded-md') as HTMLElement
    fireEvent.click(within(todayCard).getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Essay')).toBeVisible()
    expect(screen.queryByText('Could not load deadlines.')).toBeNull()
    expect((await screen.findAllByText('Data refreshed.')).length).toBeGreaterThan(0)
  })

  it('shows dashes instead of fake zeros when the statistics API is missing', async () => {
    vi.stubGlobal('fetch', mockHome())
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('400 of 1,000')).toBeVisible()
    expect(screen.getAllByText('—')).toHaveLength(3)
    expect(screen.queryByText('Could not load statistics.')).toBeNull()
    expect(screen.getByText('No weekly completion data yet.')).toBeVisible()
  })

  it('navigates from a quick action', async () => {
    vi.stubGlobal('fetch', mockHome())
    renderWithProviders(<HomePage />, { locale: 'en' })

    const link = await screen.findByRole('link', { name: 'Create a note' })
    fireEvent.click(link)

    expect(window.location.pathname).toBe('/storage')
    expect(window.location.search).toBe('?new=note')
  })
})

describe('home helpers', () => {
  it('selects Russian, English and Chinese plural forms', () => {
    expect(translate('ru', 'dashboard.today.taskCount', { count: 1 })).toBe(
      '1 задача',
    )
    expect(translate('ru', 'dashboard.today.taskCount', { count: 2 })).toBe(
      '2 задачи',
    )
    expect(translate('ru', 'dashboard.today.taskCount', { count: 5 })).toBe(
      '5 задач',
    )
    expect(translate('ru', 'dashboard.today.taskCount', { count: 21 })).toBe(
      '21 задача',
    )
    expect(translate('en', 'dashboard.today.taskCount', { count: 1 })).toBe(
      '1 task',
    )
    expect(translate('en', 'dashboard.today.taskCount', { count: 2 })).toBe(
      '2 tasks',
    )
    expect(translate('zh', 'dashboard.today.taskCount', { count: 3 })).toBe(
      '3 个任务',
    )
  })

  it('changes the day at user timezone midnight', () => {
    expect(
      todayInTimeZone('Europe/Moscow', new Date('2026-12-11T22:30:00Z')),
    ).toBe('2026-12-12')
    expect(
      todayInTimeZone('Europe/Moscow', new Date('2026-12-11T20:30:00Z')),
    ).toBe('2026-12-11')
  })

  it('builds the Monday-based week range', () => {
    expect(weekRange('2026-12-12')).toEqual({
      start: '2026-12-07',
      end: '2026-12-13',
    })
  })
})
