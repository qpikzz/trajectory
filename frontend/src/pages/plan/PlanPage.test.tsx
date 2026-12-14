import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCsrfToken } from '../../auth/api'
import { renderWithProviders } from '../../test/render'
import { monday, shiftDay, todayInBrowser } from '../schedule/dates'
import { PlanPage } from './PlanPage'

const today = todayInBrowser()
const weekStart = monday(today)
const taskDay = weekStart

type Call = {
  path: string
  method: string
  headers: Headers
  body: Record<string, unknown> | undefined
  search: URLSearchParams
}

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: 'task-1',
    plan_id: 'plan-1',
    subject_id: 'subject-1',
    subject_name: 'Math',
    title: 'Algebra lecture',
    estimated_minutes: 60,
    priority_score: 1,
    due_at: null,
    date: taskDay,
    kind: 'study',
    status: 'todo',
    starts_at: taskDay + 'T09:00:00+00:00',
    ends_at: taskDay + 'T10:00:00+00:00',
    is_pinned: false,
    source: 'system',
    topic_id: null,
    actual_minutes: null,
    evidence_attempt_id: null,
    version: 1,
    ...overrides,
  }
}

function plan(overrides: Record<string, unknown> = {}) {
  return {
    plan_id: 'plan-1',
    version: 3,
    proposal_id: null,
    timezone: 'UTC',
    horizon: 'week',
    tasks: [task()],
    rest_windows: [{
      date: taskDay,
      start: taskDay + 'T12:00:00+00:00',
      end: taskDay + 'T12:30:00+00:00',
    }],
    unscheduled_tasks: [],
    warnings: [],
    daily_max_minutes: 240,
    break_minutes: 10,
    ...overrides,
  }
}

function proposal(overrides: Record<string, unknown> = {}) {
  return {
    proposal_id: 'proposal-1',
    etag: '"proposal-1"',
    status: 'proposed',
    base_plan_version: 3,
    timezone: 'UTC',
    tasks: [task()],
    rest_windows: [],
    unscheduled_tasks: [{
      id: 'backlog-1',
      subject_id: 'subject-1',
      subject_name: 'Math',
      title: 'Extra practice',
      estimated_minutes: 30,
      due_at: null,
      reason: 'PLAN_OVER_CAPACITY',
    }],
    warnings: ['PLAN_OVER_CAPACITY'],
    diff: {
      add: [task({ id: 'task-2', title: 'New practice' })],
      update: [task({ id: 'task-3', title: 'Updated review' })],
      remove: ['task-4'],
    },
    ...overrides,
  }
}

function monthPlan() {
  return {
    plan_id: null,
    version: 0,
    timezone: 'UTC',
    horizon: 'month',
    tasks: [task({ id: 'month-task', title: 'Month review', date: shiftDay(weekStart, 7) })],
    week_budgets: [{ week_start: shiftDay(weekStart, 7), subject_id: 'subject-1', budget_minutes: 60 }],
    milestones: [],
    rest_windows: [],
    warnings: [],
  }
}

function installFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const call: Call = {
      path: url.pathname,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: new Headers(init?.headers),
      body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined,
      search: url.searchParams,
    }
    calls.push(call)
    return handler(call)
  }))
  return calls
}

function defaults(call: Call): Response | undefined {
  if (call.path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
  if (call.path === '/api/v1/plan' && call.method === 'GET') {
    if (call.search.get('view') === 'month') return Response.json(monthPlan())
    return Response.json(plan())
  }
  return undefined
}

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
})

describe('plan page', () => {
  it('renders week tasks, rest windows and the month budget view', async () => {
    const calls = installFetch((call) => defaults(call) ?? new Response(null, { status: 404 }))
    renderWithProviders(<PlanPage />, { locale: 'en' })

    expect(await screen.findByText('Algebra lecture')).toBeInTheDocument()
    expect(screen.getByText('Rest windows')).toBeInTheDocument()
    expect(screen.getByText(/12:00–12:30/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Month' }))
    expect(await screen.findByText('Month review')).toBeInTheDocument()
    expect(screen.getByText('Math · 60 min')).toBeInTheDocument()
    expect(calls.some((call) => call.path === '/api/v1/plan' && call.search.get('view') === 'month')).toBe(true)
  })

  it('pins a task with If-Match and shows the protected state', async () => {
    const taskResponse = task({ is_pinned: true, version: 2 })
    let current = plan()
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/plan' && call.method === 'GET') return Response.json(current)
      if (call.path === '/api/v1/plan/tasks/task-1' && call.method === 'PATCH') {
        current = plan({ tasks: [taskResponse] })
        return Response.json(taskResponse, { headers: { ETag: '"task-1:2"' } })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<PlanPage />, { locale: 'en' })

    const card = await screen.findByRole('article', { name: 'Algebra lecture' })
    fireEvent.click(within(card).getByRole('button', { name: /Pin/ }))

    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    const patch = calls.find((call) => call.method === 'PATCH')
    expect(patch?.headers.get('If-Match')).toBe('"task-1:1"')
    expect(patch?.headers.get('X-CSRF-Token')).toBe('csrf-fixture')
    expect(patch?.body).toEqual({ is_pinned: true })
    expect(await screen.findByText('Pinned')).toBeInTheDocument()
  })

  it('marks a study task done and shows the unavailable mini-check honestly', async () => {
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/plan/tasks/task-1/complete') {
        return Response.json({
          ...task({ status: 'done', version: 2 }),
          mini_check_required: true,
          check_session_id: null,
          reason: 'KNOWLEDGE_CHECK_UNAVAILABLE',
        }, { headers: { ETag: '"task-1:2"' } })
      }
      if (call.path === '/api/v1/plan/tasks/task-1/mini-check') {
        return Response.json({ error: { code: 'PLAN_MASTERY_CHECK_REQUIRED' } }, { status: 409 })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<PlanPage />, { locale: 'en' })

    const card = await screen.findByRole('article', { name: 'Algebra lecture' })
    fireEvent.click(within(card).getByRole('button', { name: /Mark done/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Mini-check' })
    expect(await within(dialog).findByText(/mini-check is unavailable/i)).toBeInTheDocument()
    expect(calls.some((call) => call.path === '/api/v1/plan/tasks/task-1/complete')).toBe(true)
  })

  it('skips and moves tasks through the contract fields', async () => {
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/plan/tasks/task-1' && call.method === 'PATCH') {
        return Response.json(task({ ...call.body, version: 2 }), { headers: { ETag: '"task-1:2"' } })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<PlanPage />, { locale: 'en' })

    const card = await screen.findByRole('article', { name: 'Algebra lecture' })
    fireEvent.click(within(card).getByRole('button', { name: /Skip/ }))
    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1))
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ status: 'skipped' })

    fireEvent.click(within(card).getByRole('button', { name: /Move/ }))
    const dialog = screen.getByRole('dialog', { name: 'Move task' })
    fireEvent.change(within(dialog).getByLabelText('New start'), { target: { value: taskDay + 'T11:00' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }))

    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(2))
    const move = calls.filter((call) => call.method === 'PATCH')[1]
    expect(move?.body).toEqual({
      starts_at: new Date(taskDay + 'T11:00:00Z').toISOString(),
      ends_at: new Date(taskDay + 'T12:00:00Z').toISOString(),
    })
    expect(move?.headers.get('If-Match')).toBe('"task-1:1"')
  })

  it('saves manual actual minutes', async () => {
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/plan/tasks/task-1' && call.method === 'PATCH') {
        return Response.json(task({ actual_minutes: 45, version: 2 }), { headers: { ETag: '"task-1:2"' } })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<PlanPage />, { locale: 'en' })

    const card = await screen.findByRole('article', { name: 'Algebra lecture' })
    fireEvent.click(within(card).getByRole('button', { name: /Actual minutes/ }))
    const dialog = screen.getByRole('dialog', { name: 'Actual minutes' })
    fireEvent.change(within(dialog).getByLabelText('Minutes spent'), { target: { value: '45' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({ actual_minutes: 45 })
  })

  it('confirms a proposal diff and surfaces a stale conflict', async () => {
    let stale = false
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/plan' && call.method === 'GET') {
        return Response.json(plan({ proposal_id: 'proposal-1' }))
      }
      if (call.path === '/api/v1/plan/proposals/proposal-1' && call.method === 'GET') {
        return Response.json(proposal(), { headers: { ETag: '"proposal-1"' } })
      }
      if (call.path === '/api/v1/plan/proposals/proposal-1/confirm') {
        if (stale) {
          return Response.json({ error: { code: 'PLAN_VERSION_CONFLICT' } }, { status: 409 })
        }
        return Response.json(plan())
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<PlanPage />, { locale: 'en' })

    expect(await screen.findByText('Replanning draft')).toBeInTheDocument()
    expect(screen.getByText('Added: 1 · updated: 1 · removed: 1')).toBeInTheDocument()
    expect(screen.getByText(/Extra practice/)).toBeInTheDocument()

    stale = true
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByText(/The plan or schedule changed/)).toBeInTheDocument()
    const confirm = calls.find((call) => call.path === '/api/v1/plan/proposals/proposal-1/confirm')
    expect(confirm?.headers.get('If-Match')).toBe('"proposal-1"')
  })

  it('shows backlog reasons and pinned protection', async () => {
    installFetch((call) => {
      if (call.path === '/api/v1/plan' && call.method === 'GET') {
        return Response.json(plan({
          tasks: [task({ is_pinned: true })],
          unscheduled_tasks: [{
            id: 'backlog-1',
            subject_id: 'subject-1',
            subject_name: 'Math',
            title: 'Extra practice',
            estimated_minutes: 30,
            due_at: null,
            reason: 'PLAN_OVER_CAPACITY',
          }],
          warnings: ['PLAN_OVER_CAPACITY'],
        }))
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<PlanPage />, { locale: 'en' })

    expect(await screen.findByText('Backlog and conflicts')).toBeInTheDocument()
    expect(screen.getByText('Extra practice')).toBeInTheDocument()
    expect(screen.getByText('There is not enough free time before the deadline.')).toBeInTheDocument()
    expect(screen.getByText('Pinned tasks keep their place.')).toBeInTheDocument()
    expect(screen.getByText('Pinned')).toBeInTheDocument()
  })

  it('generates a week while the month view is open', async () => {
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/plan' && call.method === 'GET') {
        return Response.json(call.search.get('view') === 'month' ? monthPlan() : plan())
      }
      if (call.path === '/api/v1/plan/generate') return Response.json(proposal())
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<PlanPage />, { locale: 'en' })

    await screen.findByText('Algebra lecture')
    fireEvent.click(screen.getByRole('button', { name: 'Month' }))
    await screen.findByText('Month review')
    fireEvent.click(screen.getByRole('button', { name: 'Generate plan' }))

    await waitFor(() => expect(calls.some((call) => call.path === '/api/v1/plan/generate')).toBe(true))
    const generate = calls.find((call) => call.path === '/api/v1/plan/generate')
    expect(generate?.body).toEqual({
      horizon: 'week',
      from: monday(today),
      to: shiftDay(monday(today), 6),
    })
    expect(await screen.findByText('Replanning draft')).toBeInTheDocument()
  })
})
