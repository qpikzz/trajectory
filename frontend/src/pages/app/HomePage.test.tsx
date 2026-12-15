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

function plan(tasks = true) {
  return {
    plan_id: 'plan-1',
    version: 1,
    proposal_id: null,
    timezone: DEFAULT_TIME_ZONE,
    tasks: tasks
      ? [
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
        ]
      : [],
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

function statsSummary() {
  return {
    period: 'week',
    timezone: DEFAULT_TIME_ZONE,
    mastery_average: 0.8,
    assessed_topics: 4,
    total_topics: 5,
    weekly_completion: 0.5,
    reported_rest_adherence: 0.75,
    learning_streak_days: 3,
  }
}

function planActual() {
  return {
    days: Array.from({ length: 7 }, (_, index) => ({
      date: shiftDay(week.start, index),
      planned_minutes: index === 0 ? 60 : 0,
      reported_actual_minutes: index === 0 ? 30 : 0,
      completed_tasks: index === 0 ? 1 : 0,
      confirmed_tasks: 0,
    })),
  }
}

interface MockOptions {
  subjects?: () => Response
  schedule?: () => Response
  stats?: () => Response
  plan?: () => Response
  wallet?: () => Response
  chats?: () => Response
  knowledge?: () => Response
  note?: () => Response
}

function chatList() {
  return {
    mentor_chat: { id: 'mentor-1', name_key: 'chat.mentor.name' },
    chats: [{ id: 'chat-1', name: 'Physics help' }],
  }
}

function withoutSchedule() {
  return {
    ...schedule(),
    semesters: [],
    patterns: [],
  }
}

function mockHome({
  subjects: subjectsResponse,
  schedule: scheduleResponse,
  stats: statsResponse,
  plan: planResponse,
  wallet: walletResponse,
  chats: chatsResponse,
  knowledge: knowledgeResponse,
  note: noteResponse,
}: MockOptions = {}) {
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
    if (path === '/api/v1/wallet') {
      if (walletResponse) return walletResponse()
      return Response.json({ balance: 120, version: 1, currency: 'coin' })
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
      if (chatsResponse) return chatsResponse()
      return Response.json({
        mentor_chat: { id: 'mentor-1', name_key: 'chat.mentor.name' },
        chats: [],
      })
    }
    if (path === '/api/v1/curriculum/subjects') {
      if (subjectsResponse) return subjectsResponse()
      return Response.json({ subjects: [subject()], next_cursor: null })
    }
    if (path === '/api/v1/knowledge-check/topics') {
      if (knowledgeResponse) return knowledgeResponse()
      return Response.json({
        topics: [
          {
            topic_id: 'topic-1',
            subject_id: 'subject-1',
            name: 'Algebra',
            mastery: 0.3,
            coverage: 0.4,
            next_review_at: null,
            source_available: true,
          },
          {
            topic_id: 'topic-2',
            subject_id: 'subject-1',
            name: 'Geometry',
            mastery: 0.5,
            coverage: 0.5,
            next_review_at: null,
            source_available: true,
          },
        ],
        next_cursor: null,
      })
    }
    if (path === '/api/v1/notes') {
      if (noteResponse) return noteResponse()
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
    if (path === '/api/v1/stats/summary') {
      if (statsResponse) return statsResponse()
      return Response.json(statsSummary())
    }
    if (path === '/api/v1/stats/plan-actual') {
      if (statsResponse) return statsResponse()
      return Response.json(planActual())
    }
    if (path === '/api/v1/plan') {
      expect(url.searchParams.get('from')).toBe(week.start)
      expect(url.searchParams.get('to')).toBe(week.end)
      if (planResponse) return planResponse()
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
  it('renders the v3 layout with data, day summary and independent blocks', async () => {
    vi.stubGlobal('fetch', mockHome())
    const { container } = renderWithProviders(<HomePage />, { locale: 'en' })

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Welcome back, Student',
      }),
    ).toBeVisible()
    expect(screen.getByText('Your day')).toBeVisible()
    expect(screen.getAllByText('1 task').length).toBeGreaterThan(0)
    expect(screen.getByText('2 deadlines')).toBeVisible()
    expect(screen.getByText('1 rest window')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Next step' })).toBeNull()
    expect(screen.queryByText('Continue with your mentor')).toBeNull()

    const todayCard = (
      await screen.findByRole('heading', { name: 'Today', level: 2 })
    ).closest('.glass-lite') as HTMLElement
    expect(await within(todayCard).findByText('Lecture')).toBeVisible()
    expect(container.querySelector('a')).toBe(
      within(todayCard).getByRole('link', { name: 'Open plan' }),
    )
    expect(within(todayCard).getByRole('link', { name: 'Open schedule' }))
      .toHaveAttribute('href', '/schedule')
    expect(within(todayCard).getByText(/09:00–10:00/)).toBeVisible()
    expect(within(todayCard).getByText(/60 minutes/)).toBeVisible()
    expect(within(todayCard).getByText('Essay')).toBeVisible()
    expect(within(todayCard).getByText('1 overdue deadline')).toBeVisible()
    expect(within(todayCard).getByText('12:00–12:30')).toBeVisible()

    const stats = screen
      .getByRole('heading', { name: 'Statistics', level: 2 })
      .closest('section') as HTMLElement
    expect(within(stats).getByText('3')).toBeVisible()
    expect(within(stats).getAllByText('50%').length).toBeGreaterThan(0)
    expect(within(stats).getByText('400')).toBeVisible()
    expect(within(stats).getByText(/of 1,000/)).toBeVisible()
    expect(within(stats).getByText('80%')).toBeVisible()
    expect(within(stats).getByText('Topics checked: 4 of 5')).toBeVisible()

    expect(await screen.findByText('Lecture notes')).toBeVisible()
    expect(screen.getByText('Topic to review')).toBeVisible()
    expect(screen.getByText('Algebra')).toBeVisible()
    expect(container.querySelector(`a[href="/notes/${noteId}"]`)).not.toBeNull()
    expect(
      container.querySelector('a[href="/knowledge-check?topic=topic-1"]'),
    ).not.toBeNull()

    expect(screen.getByText('Become an engineer')).toBeVisible()
    expect(screen.getByText('Mathematics')).toBeVisible()
    expect(screen.getByText('Free')).toBeVisible()
    expect(screen.getByText('120')).toBeVisible()

    expect(
      screen.getByRole('heading', { name: 'Plan', level: 3 }),
    ).toBeVisible()
    expect(screen.getByText('Rest kept: 75%')).toBeVisible()
    expect(screen.getByText('Average mastery: 80%')).toBeVisible()

    expect(
      screen.getByRole('link', { name: 'Upload a file' }),
    ).toHaveAttribute('href', '/storage?upload=1')
    expect(
      screen.getByRole('link', { name: 'Knowledge check' }),
    ).toHaveAttribute('href', '/knowledge-check')
  })

  it('shows a real zero coin balance returned by the wallet API', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({
        wallet: () =>
          Response.json({ balance: 0, version: 1, currency: 'coin' }),
      }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    const profile = (
      await screen.findByRole('heading', { name: 'Profile', level: 2 })
    ).closest('.glass-lite') as HTMLElement
    expect(await within(profile).findByText('0')).toBeVisible()
    expect(within(profile).getByText('Coins')).toBeInTheDocument()
  })

  it('hides the coin chip when the wallet API is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({ wallet: () => new Response(null, { status: 404 }) }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    const profile = (
      await screen.findByRole('heading', { name: 'Profile', level: 2 })
    ).closest('.glass-lite') as HTMLElement
    expect(await within(profile).findByText('Student')).toBeVisible()
    expect(within(profile).queryByText('Coins')).toBeNull()
    expect(within(profile).queryByText('—')).toBeNull()
  })

  it('links each statistics tile to its destination', async () => {
    vi.stubGlobal('fetch', mockHome())
    renderWithProviders(<HomePage />, { locale: 'en' })

    await screen.findByText('Lecture notes')
    const stats = screen
      .getByRole('heading', { name: 'Statistics', level: 2 })
      .closest('section') as HTMLElement
    expect(
      within(stats).getByRole('link', { name: /Day streak/ }),
    ).toHaveAttribute('href', '/progress')
    expect(
      within(stats).getByRole('link', { name: /Week/ }),
    ).toHaveAttribute('href', '/schedule')
    expect(
      within(stats).getByRole('link', { name: /Tokens/ }),
    ).toHaveAttribute('href', '/plans')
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
    expect(screen.queryByRole('heading', { name: 'Today' })).toBeNull()
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Welcome back, Student',
      }),
    ).toBeVisible()
  })

  it('puts the first real setup action before secondary links and statistics', async () => {
    vi.stubGlobal('fetch', mockHome({
      subjects: () => Response.json({ subjects: [], next_cursor: null }),
      schedule: () => Response.json(withoutSchedule()),
      plan: () => Response.json(plan(false)),
    }))
    const { container } = renderWithProviders(<HomePage />, { locale: 'en' })

    const first = await screen.findByRole('link', { name: 'Open subjects' })
    expect(container.querySelector('a')).toBe(first)
    expect(first).toHaveAttribute('href', '/subjects')
    expect(screen.getByText('Subjects').closest('li')).toHaveAttribute('aria-current', 'step')
    expect(screen.queryByText('Build your week plan')).toBeNull()
  })

  it('never marks an unavailable schedule as set up or infers a free day', async () => {
    vi.stubGlobal('fetch', mockHome({
      schedule: () => new Response(null, { status: 503 }),
      plan: () => Response.json({ ...plan(false), rest_windows: [] }),
    }))
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible()
    expect(screen.queryByText('Build your week plan')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Learning path' })).toBeNull()
  })

  it('shows the plan setup before the day block when the queue is not empty', async () => {
    vi.stubGlobal('fetch', mockHome({ plan: () => Response.json(plan(false)) }))
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Build your week plan')).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Open plan' }),
    ).toHaveAttribute('href', '/plan')
    expect(screen.queryByRole('heading', { name: 'Today' })).toBeNull()
    expect(screen.queryByText('Your day')).toBeNull()

    const checklist = screen.getByRole('list', { name: 'Learning path' })
    const subjectsStep = within(checklist)
      .getByText('Subjects')
      .closest('li') as HTMLElement
    const scheduleStep = within(checklist)
      .getByText('Schedule')
      .closest('li') as HTMLElement
    const planStep = within(checklist)
      .getByText('Plan')
      .closest('li') as HTMLElement
    const mentorStep = within(checklist)
      .getByText('Mentor')
      .closest('li') as HTMLElement
    expect(subjectsStep).toHaveAttribute('data-state', 'done')
    expect(scheduleStep).toHaveAttribute('data-state', 'done')
    expect(planStep).toHaveAttribute('data-state', 'current')
    expect(mentorStep).toHaveAttribute('data-state', 'ahead')
    expect(subjectsStep.querySelector('svg')).not.toBeNull()
    expect(planStep.querySelector('svg')).toBeNull()
  })

  it('marks the schedule step current when the week has no classes', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({ schedule: () => Response.json(withoutSchedule()) }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Set up your schedule')).toBeVisible()
    const checklist = screen.getByRole('list', { name: 'Learning path' })
    const step = (label: string) =>
      within(checklist).getByText(label).closest('li') as HTMLElement
    expect(step('Subjects')).toHaveAttribute('data-state', 'done')
    expect(step('Schedule')).toHaveAttribute('data-state', 'current')
    expect(step('Plan')).toHaveAttribute('data-state', 'ahead')
    expect(step('Mentor')).toHaveAttribute('data-state', 'ahead')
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
      .closest('.glass-lite') as HTMLElement
    fireEvent.click(within(todayCard).getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Essay')).toBeVisible()
    expect(screen.queryByText('Could not load deadlines.')).toBeNull()
    expect((await screen.findAllByText('Data refreshed.')).length).toBeGreaterThan(0)
  })

  it('groups unavailable metrics without fake zeros or duplicate plan links', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({ stats: () => new Response(null, { status: 404 }) }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    const stats = await screen.findByRole('heading', {
      name: 'Statistics',
      level: 2,
    })
    const section = stats.closest('section') as HTMLElement
    expect(within(section).getByText('400')).toBeVisible()
    expect(within(section).getAllByText('—')).toHaveLength(2)
    expect(within(section).getByText('Study statistics are currently unavailable.')).toBeVisible()
    expect(within(section).getByRole('link', { name: 'Open plan' })).toHaveAttribute('href', '/plan')
    expect(within(section).queryByText('0%')).toBeNull()
    expect(screen.queryByText('Could not load statistics.')).toBeNull()
  })

  it('renders one continue tile without stretching it to the full card', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({
        knowledge: () => Response.json({ topics: [], next_cursor: null }),
      }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Lecture notes')).toBeVisible()
    const section = screen
      .getByRole('heading', { name: 'Continue learning', level: 2 })
      .closest('section') as HTMLElement
    const items = within(section).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(
      within(items[0]).getByRole('link', { name: 'Continue' }),
    ).toHaveAttribute('href', `/notes/${noteId}`)
  })

  it('renders two continue tiles from notes and chats', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({
        chats: () => Response.json(chatList()),
        knowledge: () => Response.json({ topics: [], next_cursor: null }),
      }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Physics help')).toBeVisible()
    const section = screen
      .getByRole('heading', { name: 'Continue learning', level: 2 })
      .closest('section') as HTMLElement
    expect(within(section).getAllByRole('listitem')).toHaveLength(2)
  })

  it('renders three continue tiles including a low-mastery topic', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({ chats: () => Response.json(chatList()) }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Physics help')).toBeVisible()
    expect(await screen.findByText('Algebra')).toBeVisible()
    const section = screen
      .getByRole('heading', { name: 'Continue learning', level: 2 })
      .closest('section') as HTMLElement
    expect(within(section).getAllByRole('listitem')).toHaveLength(3)
  })

  it('shows recent notes as a journal with the latest first', async () => {
    vi.stubGlobal(
      'fetch',
      mockHome({
        note: () =>
          Response.json({
            items: [
              {
                id: 'note-old',
                title: 'Older note',
                updated_at: '2026-12-09T10:00:00Z',
              },
              {
                id: 'note-new',
                title: 'Newest note',
                updated_at: '2026-12-12T10:00:00Z',
              },
              {
                id: 'note-mid',
                title: 'Middle note',
                updated_at: '2026-12-10T10:00:00Z',
              },
            ],
            next_cursor: null,
          }),
        chats: () =>
          Response.json({
            mentor_chat: { id: 'mentor-1', name_key: 'chat.mentor.name' },
            chats: [],
          }),
        knowledge: () => Response.json({ topics: [], next_cursor: null }),
      }),
    )
    renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Newest note')).toBeVisible()
    const section = screen
      .getByRole('heading', { name: 'Continue learning', level: 2 })
      .closest('section') as HTMLElement
    const items = within(section).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]).getByText('Newest note')).toBeVisible()
    expect(within(items[0]).getByText('Latest note')).toBeVisible()
    expect(within(items[1]).getByText('Middle note')).toBeVisible()
    expect(within(items[2]).getByText('Older note')).toBeVisible()
    expect(within(items[1]).getByText('Note')).toBeVisible()
    expect(within(items[2]).getByText('Note')).toBeVisible()
  })

  it('uses at most three blurred glass surfaces', async () => {
    vi.stubGlobal('fetch', mockHome({ plan: () => Response.json(plan(false)) }))
    const { container } = renderWithProviders(<HomePage />, { locale: 'en' })

    expect(await screen.findByText('Build your week plan')).toBeVisible()
    expect(await screen.findByText('Lecture notes')).toBeVisible()
    expect(container.querySelectorAll('.glass').length).toBeLessThanOrEqual(3)
    expect(container.querySelectorAll('.glass-lite').length).toBeGreaterThan(0)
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
