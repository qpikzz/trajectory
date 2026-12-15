import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { clearCsrfToken } from '../../auth/api'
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
    if (url.includes('/username-availability')) return Response.json({ available: true })
    return apiError('NOT_FOUND', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<Providers><App /></Providers>)
  return fetchMock
}

function fill(label: string, value: string) {
  const input = screen.getByLabelText(new RegExp('^' + label))
  fireEvent.change(input, { target: { value } })
  return input
}

function submit(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

function strongPassword() {
  return 'Strong!Pass1-' + crypto.randomUUID()
}

async function reachAccountStep() {
  await screen.findByRole('heading', { name: 'Подтвердите возраст' })
  fill('Дата рождения', '2000-10-19')
  submit('Продолжить')
  await screen.findByRole('heading', { name: 'Создайте аккаунт' })
}

function legalReply(url: string) {
  if (!url.startsWith('/api/v1/privacy/documents/')) return undefined
  const documentType = url.split('/').at(-1)?.split('?')[0]
  if (documentType === 'ai_provider_processing') return apiError('DOCUMENT_VERSION_NOT_FOUND', 404)
  return Response.json({
    document_type: documentType, locale: 'ru', version: 'v0.1',
    content_markdown: '## Опубликованный тестовый документ',
  })
}

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
})

describe('public authentication routes', () => {
  it('takes an anonymous visitor from the root to login and opens the app after login', async () => {
    const fetchMock = setup('/', (url) => {
      if (url.endsWith('/login')) return Response.json({ status: 'authenticated', user })
    })
    await screen.findByRole('heading', { name: 'Вход' })
    expect(window.location.pathname).toBe('/login')
    fill('Электронная почта или имя пользователя', 'student')
    const password = crypto.randomUUID()
    fill('Пароль', password)
    submit('Войти')

    await screen.findByRole('navigation', { name: 'Боковая навигация' })
    expect(window.location.pathname).toBe('/')
    const login = fetchMock.mock.calls.find(([url]) => url.endsWith('/login'))?.[1]
    expect(new Headers(login?.headers).get('X-CSRF-Token')).toBe('csrf-fixture')
    expect(JSON.parse(login?.body as string)).toEqual({ identifier: 'student', password })
  })

  it('restores a session and redirects authenticated visitors away from login', async () => {
    setup('/login', (url) => {
      if (url.endsWith('/me')) return Response.json({ user })
    })
    await screen.findByRole('navigation', { name: 'Боковая навигация' })
    expect(window.location.pathname).toBe('/')
  })

  it('shows one credentials error and clears the password', async () => {
    setup('/login', (url) => {
      if (url.endsWith('/login')) return apiError('INVALID_CREDENTIALS', 401)
    })
    await screen.findByRole('heading', { name: 'Вход' })
    fill('Электронная почта или имя пользователя', 'student')
    const password = fill('Пароль', crypto.randomUUID())
    submit('Войти')
    expect(await screen.findByRole('alert')).toHaveTextContent('Неверные данные для входа')
    expect(password).toHaveValue('')
    await waitFor(() => expect(password).toHaveFocus())
  })

  it('disables login on lockout using the server retry delay', async () => {
    setup('/login', (url) => {
      if (url.endsWith('/login')) return apiError('LOGIN_LOCKED', 429, { 'Retry-After': '37' })
    })
    await screen.findByRole('heading', { name: 'Вход' })
    fill('Электронная почта или имя пользователя', 'student')
    fill('Пароль', crypto.randomUUID())
    submit('Войти')
    expect(await screen.findByRole('timer')).toHaveTextContent('37')
    expect(screen.getByRole('button', { name: 'Войти' })).toBeDisabled()
  })

  it('shows a neutral refusal for an underage applicant without opening the account form', async () => {
    setup('/register', (url) => {
      if (url.endsWith('/age-check')) return apiError('AGE_RESTRICTED', 403)
    })
    await screen.findByRole('heading', { name: 'Подтвердите возраст' })
    const date = fill('Дата рождения', '2022-10-19')
    submit('Продолжить')
    expect(await screen.findByRole('alert')).toHaveTextContent('Возраст должен быть от 14 до 100 лет')
    expect(date).toHaveValue('')
    expect(screen.queryByLabelText(/^Электронная почта/)).not.toBeInTheDocument()
  })

  it('rejects a birth date older than the maximum only after submit', async () => {
    setup('/register')
    await screen.findByRole('heading', { name: 'Подтвердите возраст' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const date = fill('Дата рождения', '1900-01-01')
    submit('Продолжить')
    expect(await screen.findByRole('alert')).toHaveTextContent('Возраст должен быть от 14 до 100 лет')
    expect(date).toHaveValue('')
    expect(screen.queryByLabelText(/^Электронная почта/)).not.toBeInTheDocument()
  })

  it('keeps acceptance and submission disabled while the required documents are unavailable', async () => {
    setup('/register', (url) => {
      if (url.endsWith('/age-check')) return Response.json({ eligible: true, age_token: 'age-fixture' })
    })
    await reachAccountStep()
    expect(await screen.findByText(/Обязательные документы недоступны/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Согласен на обработку персональных данных/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Зарегистрироваться' })).toBeDisabled()
  })

  it('does not accept available consents in place of an unpublished privacy policy', async () => {
    setup('/register', (url) => {
      if (url.endsWith('/age-check')) return Response.json({ eligible: true, age_token: 'age-fixture' })
      if (url.includes('/documents/privacy_policy')) return apiError('DOCUMENT_VERSION_NOT_FOUND', 404)
      return legalReply(url)
    })
    await reachAccountStep()
    expect(await screen.findByText(/Обязательные документы недоступны/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Политика конфиденциальности/ })).toHaveAttribute('href', '/privacy')
    expect(screen.getByRole('button', { name: 'Зарегистрироваться' })).toBeDisabled()
    for (const control of screen.getAllByRole('checkbox')) expect(control).toBeDisabled()
  })

  it('allows local test registration and signs the user in automatically', async () => {
    const fetchMock = setup('/register', (url) => {
      if (url.endsWith('/age-check')) {
        return Response.json({ eligible: true, age_token: 'age-fixture', test_registration_enabled: true })
      }
      if (url.endsWith('/register')) {
        return Response.json({ status: 'registered', user }, { status: 202 })
      }
    })
    await reachAccountStep()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    fill('Электронная почта', 'fixture@example.ru')
    fill('Имя пользователя', 'fresh_student')
    fill('Как к вам обращаться', 'Мария Ли')
    const secret = strongPassword()
    fill('Пароль', secret)
    fill('Повторите пароль', secret)
    submit('Зарегистрироваться')

    await screen.findByRole('navigation', { name: 'Боковая навигация' })
    expect(window.location.pathname).toBe('/')
    const sent = fetchMock.mock.calls.find(([url]) => url.endsWith('/register'))?.[1]
    expect(JSON.parse(sent?.body as string)).toMatchObject({
      test_registration: true,
      pd_consent: false,
      terms_accepted: false,
      pd_document_version: null,
      terms_document_version: null,
      ai_provider_consent: false,
    })
  })

  it('keeps the password controls independent and submits versioned consents into pending state', async () => {
    const fetchMock = setup('/register', (url) => {
      if (url.endsWith('/age-check')) return Response.json({ eligible: true, age_token: 'age-fixture' })
      if (url.endsWith('/register')) {
        return Response.json({
          status: 'pending_verification',
          challenge_id: 'registration-challenge',
          expires_in: 600,
        }, { status: 202 })
      }
      return legalReply(url)
    })
    await reachAccountStep()
    fill('Электронная почта', 'fixture@example.ru')
    fill('Имя пользователя', 'fresh_student')
    fill('Как к вам обращаться', 'Мария Ли')
    const secret = strongPassword()
    const first = fill('Пароль', secret)
    const second = fill('Повторите пароль', secret)
    fireEvent.click(screen.getAllByRole('button', { name: 'Показать пароль' })[0]!)
    expect(first).toHaveAttribute('type', 'text')
    expect(second).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Показать пароль' }))
    expect(second).toHaveAttribute('type', 'text')
    fireEvent.click(screen.getAllByRole('button', { name: 'Скрыть пароль' })[0]!)
    expect(first).toHaveAttribute('type', 'password')
    expect(second).toHaveAttribute('type', 'text')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Зарегистрироваться' })).toBeEnabled())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/username-availability?username=fresh_student', expect.anything(),
    ))
    expect(screen.getByRole('checkbox', { name: /ИИ-провайдером/ })).toBeDisabled()
    expect(screen.getByRole('link', { name: /Политика конфиденциальности · Версия/ })).toHaveAttribute('href', '/privacy?version=v0.1')
    fireEvent.click(screen.getByRole('checkbox', { name: /Согласен на обработку персональных данных/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Принимаю пользовательское соглашение/ }))
    submit('Зарегистрироваться')

    await screen.findByRole('heading', { name: 'Проверьте почту' })
    expect(window.location.pathname).toBe('/register/verify')
    const sent = fetchMock.mock.calls.find(([url]) => url.endsWith('/register'))?.[1]
    expect(JSON.parse(sent?.body as string)).toMatchObject({
      age_token: 'age-fixture', username: 'fresh_student', password: secret, password_confirm: secret,
      pd_document_version: 'v0.1', terms_document_version: 'v0.1', pd_consent: true, terms_accepted: true,
      ai_provider_consent: false, ai_provider_document_version: null, honeypot: '',
    })
    expect(Object.values(window.localStorage)).not.toContain(secret)
    expect(Object.values(window.sessionStorage)).not.toContain('age-fixture')
  })

  it.each([
    ['/terms', 'Как начать'],
    ['/privacy', 'Кто получает доступ'],
    ['/privacy?document=pd_processing', 'Персонализация учебного пространства'],
    ['/privacy?document=ai_provider_processing', 'Ответы учебного наставника'],
  ])('shows the original as a read-only draft on %s when unpublished', async (path, title) => {
    await import('./LegalDocumentPage')
    setup(path)
    expect(await screen.findByRole('heading', { name: title })).toBeVisible()
    expect(screen.getByText(/Проект для ознакомления/)).toBeVisible()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('never substitutes a draft for a requested publication', async () => {
    setup('/terms?version=v2')
    expect(await screen.findByText(/Опубликованный документ пока недоступен/)).toBeVisible()
    expect(screen.queryByRole('article')).toBeNull()
  })

  it('renders only the selected legal Markdown version and strips unsafe elements', async () => {
    // Load the lazy module before starting the DOM query timeout.
    await import('./LegalDocumentPage')
    setup('/terms?version=v0.1', (url) => {
      if (url === '/api/v1/privacy/documents/terms?locale=ru&version=v0.1') {
        return Response.json({
          document_type: 'terms', locale: 'ru', version: 'v0.1',
          content_markdown: '## Из документа\n\n<strong>Удалить из HTML</strong>\n\n[Ссылка](https://example.org)',
        })
      }
    })
    expect(await screen.findByRole('heading', { name: 'Из документа' })).toBeInTheDocument()
    expect(screen.getByText('Версия v0.1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ссылка' })).toHaveAttribute('href', 'https://example.org')
    expect(document.querySelector('article strong')).toBeNull()
  }, 20_000)
})
