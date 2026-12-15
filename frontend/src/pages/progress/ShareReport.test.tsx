import { fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { translate } from '../../i18n/catalog'
import { renderWithProviders } from '../../test/render'
import { makePoster } from './poster'
import { ShareReport } from './ShareReport'

vi.mock('./poster', () => ({ makePoster: vi.fn() }))

const stats = { username: 'student', streak: 23, period: '2026', duration: '45 мин', tasks: 2 }

afterEach(() => vi.restoreAllMocks())

it('previews the selected stats, offers a PNG and revokes its temporary URL on close', async () => {
  vi.mocked(makePoster).mockResolvedValue(new Blob(['image'], { type: 'image/png' }))
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const close = vi.fn()
  const view = renderWithProviders(<ShareReport stats={stats} close={close} />)
  expect(await screen.findByRole('img')).toHaveAccessibleName(/@student.*23 дня подряд.*45 мин/)
  expect(screen.getByRole('link', { name: 'Скачать PNG' })).toHaveAttribute('download', 'trajectory.png')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(close).toHaveBeenCalledOnce()
  view.unmount()
  expect(create).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledWith('blob:preview')
})

it('shows a failure instead of offering a broken download', async () => {
  vi.mocked(makePoster).mockRejectedValue(new Error('image unavailable'))
  renderWithProviders(<ShareReport stats={stats} close={vi.fn()} />)
  expect(await screen.findByText(/Не удалось создать баннер/)).toBeVisible()
  expect(screen.queryByRole('link')).toBeNull()
})

it.each([[1,'день'], [2,'дня'], [11,'дней'], [21,'день']] as const)('formats a %i-day streak', (count, word) => {
  expect(translate('ru', 'dashboard.share.days', { count })).toBe(word + ' подряд')
})

it('regenerates the PNG in the chosen theme without changing the app theme', async () => {
  vi.mocked(makePoster).mockResolvedValue(new Blob(['image'], { type: 'image/png' }))
  vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  renderWithProviders(<ShareReport stats={stats} close={vi.fn()} />)
  await screen.findByRole('img')
  const original = document.documentElement.dataset.theme
  const next = screen.getByRole('button', { pressed: false })
  fireEvent.click(next)
  expect(await screen.findByRole('img')).toHaveAttribute('src', 'blob:second')
  expect(revoke).toHaveBeenCalledWith('blob:first')
  expect(next).toHaveAttribute('aria-pressed', 'true')
  expect(document.documentElement.dataset.theme).toBe(original)
})
