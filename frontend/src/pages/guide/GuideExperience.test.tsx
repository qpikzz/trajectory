import { fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { clearCsrfToken } from '../../auth/api'
import { renderWithProviders } from '../../test/render'
import { GuideExperience } from './GuideExperience'
import type { GuideState } from './guide-api'

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
})

it('replays a completed guide without replacing its confirmed steps', async () => {
  const finished: GuideState = {
    guide_version: 'tour-v1',
    phase: 'actions',
    status: 'completed',
    dismissed: false,
    steps: [
      { step_id: 'mentor_chat', kind: 'tour', status: 'confirmed' },
      { step_id: 'first_message', kind: 'tour', status: 'confirmed' },
    ],
  }
  const requests = vi.fn(async (path: string) => {
    if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
    return Response.json(finished)
  })
  vi.stubGlobal('fetch', requests)
  renderWithProviders(<GuideExperience pathname="/settings" onNavigate={() => true} />, { locale: 'en' })

  const restart = screen.getByRole('button', { name: 'Restart tour' })
  await vi.waitFor(() => expect(restart).toBeEnabled())
  fireEvent.click(restart)
  await screen.findByRole('heading', { name: 'Open the mentor chat' })
  expect(screen.getByText('2 of 2 confirmed')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByRole('heading', { name: 'Send your first message' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Finish replay' }))
  expect(screen.getByText('Tour complete')).toBeVisible()
  expect(requests.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/guide/me', '/api/v1/auth/csrf', '/api/v1/guide/restart',
  ])
})

it('returns from the final hint to an unfinished step and waits for its section to render', async () => {
  const unfinished: GuideState = {
    guide_version: 'tour-v1',
    phase: 'tour',
    status: 'in_progress',
    dismissed: false,
    steps: [
      { step_id: 'mentor_chat', kind: 'tour', status: 'confirmed' },
      { step_id: 'plan', kind: 'tour', status: 'pending' },
      { step_id: 'settings', kind: 'tour', status: 'confirmed' },
    ],
  }
  const requests = vi.fn(async (path: string) => {
    if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
    if (path === '/api/v1/guide/route-open') return Response.json({
      ...unfinished,
      phase: 'actions',
      status: 'completed',
      steps: unfinished.steps.map((step) => ({ ...step, status: 'confirmed' })),
    })
    return Response.json(unfinished)
  })
  vi.stubGlobal('fetch', requests)

  function Workspace() {
    const [pathname, setPathname] = useState('/settings')
    const [ready, setReady] = useState(false)
    return <div data-guide-shell>
      <GuideExperience pathname={pathname} onNavigate={(path) => { setPathname(path); return true }} />
      {pathname === '/plan' && <section data-guide-section="/plan">
        {ready ? <h1 ref={(element) => {
          if (element) element.getClientRects = () => [new DOMRect(0, 0, 100, 20)] as unknown as DOMRectList
        }}>Plan</h1> : <button onClick={() => setReady(true)}>Render plan</button>}
      </section>}
    </div>
  }

  renderWithProviders(<Workspace />, { locale: 'en' })
  const restart = screen.getByRole('button', { name: 'Restart tour' })
  await vi.waitFor(() => expect(restart).toBeEnabled())
  fireEvent.click(restart)
  await screen.findByRole('heading', { name: 'Open the mentor chat' })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('2 of 3 confirmed')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Go to unfinished step' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open section' }))
  expect(requests.mock.calls.map(([path]) => path)).not.toContain('/api/v1/guide/route-open')
  fireEvent.click(screen.getByRole('button', { name: 'Render plan' }))
  expect(await screen.findByText('Tour complete')).toBeVisible()
  expect(requests.mock.calls.filter(([path]) => path === '/api/v1/guide/route-open')).toHaveLength(1)
})

it('only confirms a section after visiting it, never by advancing the hint', async () => {
  const started: GuideState = {
    guide_version: 'tour-v1',
    phase: 'tour',
    status: 'in_progress',
    dismissed: false,
    steps: [
      { step_id: 'mentor_chat', kind: 'tour', status: 'pending' },
      { step_id: 'plan', kind: 'tour', status: 'pending' },
    ],
  }
  const requests = vi.fn(async (path: string) => {
    if (path === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
    return Response.json(started)
  })
  vi.stubGlobal('fetch', requests)
  const navigate = vi.fn(() => true)
  renderWithProviders(<GuideExperience pathname="/" onNavigate={navigate} />, { locale: 'en' })

  await screen.findByRole('heading', { name: 'Open the mentor chat' })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('0 of 2 confirmed')).toBeVisible()
  expect(requests.mock.calls.map(([path]) => path)).toEqual(['/api/v1/guide/me'])
  fireEvent.click(screen.getByRole('button', { name: 'Open section' }))
  expect(navigate).toHaveBeenCalledWith('/plan')
  expect(requests).toHaveBeenCalledTimes(1)
})
