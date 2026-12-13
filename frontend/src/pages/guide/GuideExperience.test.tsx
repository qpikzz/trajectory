import { fireEvent, screen } from '@testing-library/react'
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
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByText('Tour complete')).toBeVisible()
  expect(requests.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/guide/me', '/api/v1/auth/csrf', '/api/v1/guide/restart',
  ])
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
