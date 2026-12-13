import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { clearCsrfToken } from '../../auth/api'
import { clearChallenge, rememberChallenge } from '../../auth/pending-challenge'
import { Providers } from '../../test/providers'

const user = {
  id: 'student-id',
  username: 'student',
  display_name: 'Student',
  role: 'user',
  plan: 'free',
  onboarding_completed: true,
}

function apiError(code: string, status: number, headers?: HeadersInit) {
  return Response.json({ error: { code } }, { status, headers })
}

function setup(
  path: string,
  replies: (url: string, init?: RequestInit) => Response | undefined = () => undefined,
) {
  window.history.replaceState(null, '', path)
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const reply = replies(url, init)
    if (reply) return reply
    if (url === '/api/v1/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
    if (url === '/api/v1/auth/me') return apiError('UNAUTHENTICATED', 401)
    return apiError('NOT_FOUND', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<Providers><App /></Providers>)
  return fetchMock
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(new RegExp('^' + label)), { target: { value } })
}

function codeInputs() {
  return screen.getAllByRole('textbox') as HTMLInputElement[]
}

function pasteCode(code: string) {
  fireEvent.paste(codeInputs()[0]!, { clipboardData: { getData: () => code } })
}

function values(inputs: HTMLInputElement[]) {
  return inputs.map((input) => input.value)
}

afterEach(() => {
  clearCsrfToken()
  clearChallenge()
  vi.unstubAllGlobals()
})

describe('code entry screens', () => {
  it('opens the 2FA screen after the password step and verifies a pasted code', async () => {
    const fetchMock = setup('/login', (url) => {
      if (url.endsWith('/login')) {
        return Response.json({
          status: '2fa_required',
          challenge_id: 'login-challenge',
          expires_in: 600,
        })
      }
      if (url.endsWith('/login/verify')) return Response.json({ status: 'authenticated', user })
    })
    await screen.findByRole('heading', { name: 'Вход' })
    fill('Электронная почта или имя пользователя', 'student')
    fill('Пароль', crypto.randomUUID())
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }))

    await screen.findByRole('heading', { name: 'Подтвердите вход' })
    expect(window.location.pathname).toBe('/login/2fa')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Повторить через \d+ с/ })).toBeDisabled()
    })

    pasteCode('123456')
    expect(values(codeInputs())).toEqual(['1', '2', '3', '4', '5', '6'])
    fireEvent.click(screen.getByRole('checkbox', { name: /Доверять этому устройству/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить вход' }))

    await screen.findByRole('navigation', { name: 'Боковая навигация' })
    expect(window.location.pathname).toBe('/')
    const sent = fetchMock.mock.calls.find(([url]) => url.endsWith('/login/verify'))?.[1]
    expect(JSON.parse(sent?.body as string)).toEqual({
      challenge_id: 'login-challenge',
      code: '123456',
      trust_device: true,
    })
  })

  it('advances on input and returns to the previous cell on backspace', async () => {
    rememberChallenge('login', 'login-challenge', 600)
    setup('/login/2fa')
    await screen.findByRole('heading', { name: 'Подтвердите вход' })

    const inputs = codeInputs()
    fireEvent.change(inputs[0]!, { target: { value: '1' } })
    expect(inputs[1]).toHaveFocus()

    fireEvent.keyDown(inputs[1]!, { key: 'Backspace' })
    expect(inputs[0]).toHaveFocus()
    expect(values(codeInputs())).toEqual(['', '', '', '', '', ''])
  })

  it('shows a code error, clears the cells and focuses the first one', async () => {
    rememberChallenge('registration', 'registration-challenge', 600)
    setup('/register/verify', (url) => {
      if (url.endsWith('/register/verify-email')) return apiError('CODE_INVALID', 400)
    })
    await screen.findByRole('heading', { name: 'Проверьте почту' })

    pasteCode('111111')
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить почту' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Неверный или истёкший код')
    expect(values(codeInputs())).toEqual(['', '', '', '', '', ''])
    await waitFor(() => expect(codeInputs()[0]).toHaveFocus())
  })

  it('blocks input and offers a restart when the challenge has expired', async () => {
    rememberChallenge('login', 'expired-challenge', 0)
    setup('/login/2fa')
    await screen.findByRole('heading', { name: 'Подтвердите вход' })

    expect(await screen.findByRole('alert')).toHaveTextContent('Сессия подтверждения истекла')
    expect(codeInputs()[0]).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Подтвердить вход' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Вернуться ко входу' })).toHaveAttribute('href', '/login')
  })

  it('verifies the email code and returns to login with a status message', async () => {
    rememberChallenge('registration', 'registration-challenge', 600)
    const fetchMock = setup('/register/verify', (url) => {
      if (url.endsWith('/register/verify-email')) return Response.json({ status: 'verified' })
    })
    await screen.findByRole('heading', { name: 'Проверьте почту' })

    pasteCode('654321')
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить почту' }))

    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(window.location.search).toBe('?verified=1')
    expect(await screen.findByRole('status')).toHaveTextContent('Почта подтверждена')
    const sent = fetchMock.mock.calls.find(([url]) => url.endsWith('/register/verify-email'))?.[1]
    expect(JSON.parse(sent?.body as string)).toEqual({
      challenge_id: 'registration-challenge',
      code: '654321',
    })
  })

  it('asks to start the registration again when no challenge is in memory', async () => {
    setup('/register/verify')
    await screen.findByRole('heading', { name: 'Проверьте почту' })

    expect(screen.getByRole('alert')).toHaveTextContent('Сессия подтверждения не найдена')
    expect(screen.getByRole('link', { name: 'Начать регистрацию заново' })).toHaveAttribute('href', '/register')
  })
})
