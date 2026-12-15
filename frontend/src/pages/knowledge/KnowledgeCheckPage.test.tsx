import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCsrfToken } from '../../auth/api'
import { renderWithProviders } from '../../test/render'
import { KnowledgeCheckPage } from './KnowledgeCheckPage'

const TOPIC_A = '11111111-1111-1111-1111-111111111111'
const TOPIC_B = '22222222-2222-2222-2222-222222222222'
const SESSION = '33333333-3333-3333-3333-333333333333'
const FUTURE = new Date(Date.now() + 60 * 60 * 1000).toISOString()
const NEXT_REVIEW = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
const CREATED = new Date().toISOString()

type Call = {
  path: string
  method: string
  headers: Headers
  body: Record<string, unknown> | undefined
  search: URLSearchParams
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

function topicA(overrides: Record<string, unknown> = {}) {
  return {
    topic_id: TOPIC_A,
    subject_id: 'subject-1',
    name: 'Algebra',
    mastery: 0.4,
    coverage: 1,
    next_review_at: null,
    source_available: true,
    ...overrides,
  }
}

function topicB(overrides: Record<string, unknown> = {}) {
  return {
    topic_id: TOPIC_B,
    subject_id: 'subject-1',
    name: 'Incomplete notes',
    mastery: null,
    coverage: 0,
    next_review_at: null,
    source_available: false,
    ...overrides,
  }
}

function questions() {
  return [
    {
      question_id: 'q1',
      topic_id: TOPIC_A,
      format: 'single_choice',
      prompt: 'Choose one',
      options: [{ id: 'a', text: 'Alpha' }, { id: 'b', text: 'Beta' }],
      source_quote: 'The first source quote for the check.',
      source_document_id: 'doc-1',
    },
    {
      question_id: 'q2',
      topic_id: TOPIC_A,
      format: 'multiple_choice',
      prompt: 'Choose many',
      options: [{ id: 'x', text: 'Xray' }, { id: 'y', text: 'Yankee' }, { id: 'z', text: 'Zulu' }],
      source_quote: 'The second source quote for the check.',
      source_document_id: 'doc-1',
    },
    {
      question_id: 'q3',
      topic_id: TOPIC_A,
      format: 'short_answer',
      prompt: 'Short prompt',
      options: [],
      source_quote: 'The third source quote for the check.',
      source_document_id: 'doc-1',
    },
    {
      question_id: 'q4',
      topic_id: TOPIC_A,
      format: 'free_explanation',
      prompt: 'Explain prompt',
      options: [],
      source_quote: 'The fourth source quote for the check.',
      source_document_id: 'doc-1',
    },
  ]
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    session_id: SESSION,
    status: 'ready',
    version: 1,
    question_count: 4,
    expires_at: FUTURE,
    questions: questions(),
    ...overrides,
  }
}

function mastery() {
  return {
    subjects: [{ subject_id: 'subject-1', mastery: 0.4, assessed_topics: 1, total_topics: 2 }],
    topics: [{
      topic_id: TOPIC_A,
      mastery: 0.4,
      qualified_checks: 0,
      last_checked_at: null,
      next_review_at: null,
      review_step: 0,
    }],
  }
}

function feedback(questionId: string) {
  if (questionId === 'q1') {
    return { question_id: 'q1', score: 1, covered_points: [], missed_points: [], misconceptions: [] }
  }
  if (questionId === 'q2') {
    return {
      question_id: 'q2',
      score: 0.5,
      covered_points: ['First point'],
      missed_points: ['Second point'],
      misconceptions: [],
    }
  }
  if (questionId === 'q3') {
    return { question_id: 'q3', score: 1, covered_points: [], missed_points: [], misconceptions: [] }
  }
  return {
    question_id: 'q4',
    score: 0.5,
    covered_points: ['Explained the main idea'],
    missed_points: ['Missed the detail'],
    misconceptions: ['Confused two terms'],
  }
}

function result() {
  return {
    attempt_id: '44444444-4444-4444-4444-444444444444',
    score: 0.75,
    mastery_updates: [{
      topic_id: TOPIC_A,
      mastery: 0.7,
      qualified_checks: 1,
      last_checked_at: CREATED,
      next_review_at: NEXT_REVIEW,
      review_step: 0,
      mastered: false,
    }],
    next_review_at: NEXT_REVIEW,
    mastered: false,
    confirmed_plan_task_id: null,
  }
}

function defaults(call: Call): Response | undefined {
  if (call.path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
  if (call.path === '/api/v1/knowledge-check/topics' && call.method === 'GET') {
    return Response.json({ topics: [topicA(), topicB()], next_cursor: null })
  }
  if (call.path === '/api/v1/knowledge-check/mastery' && call.method === 'GET') {
    return Response.json(mastery())
  }
  if (call.path === '/api/v1/knowledge-check/attempts' && call.method === 'GET') {
    return Response.json({ attempts: [], next_cursor: null })
  }
  return undefined
}

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
})

describe('knowledge check page', () => {
  it('selects a due topic, warns about missing material and starts a session', async () => {
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/knowledge-check/sessions' && call.method === 'POST') {
        return Response.json({
          session_id: SESSION,
          status: 'ready',
          question_count: 4,
          version: 1,
          etag: '"knowledge:session-1:1"',
        }, { status: 201, headers: { ETag: '"knowledge:session-1:1"' } })
      }
      if (call.path === '/api/v1/knowledge-check/sessions/' + SESSION && call.method === 'GET') {
        return Response.json(session(), { headers: { ETag: '"knowledge:session-1:1"' } })
      }
      if (call.path === '/api/v1/knowledge-check/attempts' && call.method === 'GET') {
        return Response.json({
          attempts: [{
            attempt_id: 'attempt-old',
            session_id: 'session-old',
            score: 0.8,
            topic_ids: [TOPIC_A],
            created_at: CREATED,
          }],
          next_cursor: null,
        })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<KnowledgeCheckPage />, { initialPath: '/knowledge-check?topic=' + TOPIC_A, locale: 'en' })

    const algebra = await screen.findByRole('checkbox', { name: /Algebra/ })
    expect(algebra).toBeChecked()
    expect(screen.getByText('Low mastery')).toBeInTheDocument()
    expect(screen.getByText('Recent checks')).toBeInTheDocument()
    expect(screen.getByText('Score: 80%')).toBeInTheDocument()
    expect(screen.getByText('No indexed material — this check is unavailable.')).toBeInTheDocument()

    const unavailable = screen.getByRole('checkbox', { name: /Incomplete notes/ })
    fireEvent.click(unavailable)
    expect(await screen.findByText('Link an indexed study file to the subject.')).toBeInTheDocument()
    const start = screen.getByRole('button', { name: 'Start check' })
    expect(start).toBeDisabled()

    fireEvent.click(unavailable)
    expect(start).toBeEnabled()
    fireEvent.click(start)

    await waitFor(() => expect(calls.some((call) => call.path === '/api/v1/knowledge-check/sessions' && call.method === 'POST')).toBe(true))
    const created = calls.find((call) => call.path === '/api/v1/knowledge-check/sessions' && call.method === 'POST')
    expect(created?.body).toEqual({ topic_ids: [TOPIC_A], source: 'manual' })
    expect(created?.headers.get('X-CSRF-Token')).toBe('csrf-fixture')
    expect(await screen.findByText('Choose one')).toBeInTheDocument()
  })

  it('answers all question formats and shows the result with mastery and evidence', async () => {
    let version = 1
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/knowledge-check/sessions/' + SESSION && call.method === 'GET') {
        return Response.json(session(), { headers: { ETag: '"knowledge:session-1:1"' } })
      }
      if (call.path === '/api/v1/knowledge-check/sessions/' + SESSION + '/answers' && call.method === 'POST') {
        version += 1
        const payload = (call.body?.answers ?? []) as Array<{ question_id: string }>
        return Response.json([feedback(payload[0].question_id)], {
          headers: { ETag: '"knowledge:session-1:' + version + '"' },
        })
      }
      if (call.path === '/api/v1/knowledge-check/sessions/' + SESSION + '/complete' && call.method === 'POST') {
        return Response.json(result())
      }
      if (call.path === '/api/v1/knowledge-check/attempts/' + '44444444-4444-4444-4444-444444444444') {
        return Response.json({
          ...result(),
          session_id: SESSION,
          created_at: CREATED,
          answers: [
            { ...feedback('q1'), answer: 'a' },
            { ...feedback('q2'), answer: ['x', 'y'] },
            { ...feedback('q3'), answer: 'photosynthesis' },
            { ...feedback('q4'), answer: 'Because cells use energy' },
          ],
        })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<KnowledgeCheckPage />, { initialPath: '/knowledge-check/' + SESSION, locale: 'en' })

    expect(await screen.findByText('Choose one')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Alpha' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }))
    expect(await screen.findByText('Correct answer')).toBeInTheDocument()
    let submitted = calls.filter((call) => call.path.endsWith('/answers'))
    expect(submitted[0].body).toEqual({ answers: [{ question_id: 'q1', answer: 'a' }] })
    expect(submitted[0].headers.get('If-Match')).toBe('"knowledge:session-1:1"')
    expect(submitted[0].headers.get('X-CSRF-Token')).toBe('csrf-fixture')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Choose many')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Xray' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Yankee' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }))
    expect(await screen.findByText('Partially correct answer')).toBeInTheDocument()
    expect(screen.getByText('First point')).toBeInTheDocument()
    expect(screen.getByText('Second point')).toBeInTheDocument()
    submitted = calls.filter((call) => call.path.endsWith('/answers'))
    expect(submitted[1].body).toEqual({ answers: [{ question_id: 'q2', answer: ['x', 'y'] }] })
    expect(submitted[1].headers.get('If-Match')).toBe('"knowledge:session-1:2"')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Short prompt')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Short prompt'), { target: { value: 'photosynthesis' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }))
    await screen.findByText('Answer saved')
    submitted = calls.filter((call) => call.path.endsWith('/answers'))
    expect(submitted[2].body).toEqual({ answers: [{ question_id: 'q3', answer: 'photosynthesis' }] })
    expect(submitted[2].headers.get('If-Match')).toBe('"knowledge:session-1:3"')

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Explain prompt')).toBeInTheDocument()
    const explanation = screen.getByLabelText('Explain prompt')
    fireEvent.change(explanation, { target: { value: 'Because cells use energy' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }))
    expect(await screen.findByText('Confused two terms')).toBeInTheDocument()
    expect(screen.getByText('Missed the detail')).toBeInTheDocument()
    expect(screen.getByText('Explained the main idea')).toBeInTheDocument()
    submitted = calls.filter((call) => call.path.endsWith('/answers'))
    expect(submitted[3].body).toEqual({ answers: [{ question_id: 'q4', answer: 'Because cells use energy' }] })
    expect(submitted[3].headers.get('If-Match')).toBe('"knowledge:session-1:4"')

    const finish = screen.getByRole('button', { name: 'Finish check' })
    expect(finish).toBeEnabled()
    fireEvent.click(finish)

    expect(await screen.findByText('Final score: 75%')).toBeInTheDocument()
    expect(screen.getByText('Next review:', { exact: false })).toBeInTheDocument()
    const complete = calls.find((call) => call.path.endsWith('/complete'))
    expect(complete?.headers.get('If-Match')).toBe('"knowledge:session-1:5"')
    expect(complete?.headers.get('X-CSRF-Token')).toBe('csrf-fixture')

    const table = screen.getByRole('table')
    expect(within(table).getByText('Algebra')).toBeInTheDocument()
    expect(within(table).getByText(/40%/)).toBeInTheDocument()
    expect(within(table).getByText(/70%/)).toBeInTheDocument()
    expect(within(table).getByText('In progress')).toBeInTheDocument()
    expect(screen.getByText('44444444-4444-4444-4444-444444444444')).toBeInTheDocument()
    expect(await screen.findByText('Completed:')).toBeInTheDocument()
    expect(screen.getAllByText('Your answer:')).toHaveLength(4)
    expect(screen.getByText('Because cells use energy')).toBeInTheDocument()
  })

  it('shows an honest unavailable state when the session cannot be opened', async () => {
    installFetch((call) => {
      if (call.path === '/api/v1/knowledge-check/sessions/session-unavailable' && call.method === 'GET') {
        return Response.json({ error: { code: 'KNOWLEDGE_SESSION_UNAVAILABLE' } }, { status: 409 })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<KnowledgeCheckPage />, { initialPath: '/knowledge-check/session-unavailable', locale: 'en' })

    expect(await screen.findByText('This check is unavailable')).toBeInTheDocument()
    expect(screen.getByText('There are not enough suitable questions for this check yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New check' })).toHaveAttribute('href', '/knowledge-check')
  })

  it('keeps a free explanation draft when grading is unavailable', async () => {
    const freeQuestion = questions()[3]
    const calls = installFetch((call) => {
      if (call.path === '/api/v1/knowledge-check/sessions/' + SESSION && call.method === 'GET') {
        return Response.json(session({ question_count: 1, questions: [freeQuestion] }), {
          headers: { ETag: '"knowledge:session-1:1"' },
        })
      }
      if (call.path === '/api/v1/knowledge-check/sessions/' + SESSION + '/answers' && call.method === 'POST') {
        return Response.json({ error: { code: 'LLM_UNAVAILABLE' } }, { status: 503 })
      }
      return defaults(call) ?? new Response(null, { status: 404 })
    })
    renderWithProviders(<KnowledgeCheckPage />, { initialPath: '/knowledge-check/' + SESSION, locale: 'en' })

    const explanation = await screen.findByLabelText('Explain prompt')
    fireEvent.change(explanation, { target: { value: 'My current explanation' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }))

    expect(await screen.findByText('Answer grading is temporarily unavailable. Try again later.')).toBeInTheDocument()
    expect(screen.getByText('Your answer is kept in the field. Try submitting it later.')).toBeInTheDocument()
    expect(screen.getByLabelText('Explain prompt')).toHaveValue('My current explanation')
    expect(calls.filter((call) => call.path.endsWith('/answers'))).toHaveLength(1)
  })
})
