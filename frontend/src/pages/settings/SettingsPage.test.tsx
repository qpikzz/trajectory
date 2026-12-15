import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteView } from '../../app/RouteView'
import { clearCsrfToken } from '../../auth/api'
import { renderWithProviders } from '../../test/render'
import { requestExportLink } from '../storage/api'
import SettingsPage from './SettingsPage'
import { DeletionGuard } from './Deletion'

const none = { status: 'none', cancelable: false, execute_after: null }
const scheduled = { ...none, status: 'scheduled', cancelable: true, execute_after: '2099-01-01T10:00:00Z' }
const notFound = () => Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })
type Reply = (path: string, method: string, body: Record<string, string>) => Response | undefined

function setup(path: string, reply: Reply, route = false) {
  const requests = vi.fn(async (url: string, options: RequestInit) => {
    const endpoint = url.slice('/api/v1'.length)
    const method = options.method ?? 'GET'
    if (endpoint === '/auth/csrf') return Response.json({ csrf_token: 'csrf-fixture' })
    if (method !== 'GET') expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-fixture')
    const response = reply(endpoint, method, JSON.parse(String(options.body || '{}')))
    if (response) return response
    if (endpoint === '/privacy/deletion' && method === 'GET') return Response.json(none)
    return notFound()
  })
  vi.stubGlobal('fetch', requests)
  renderWithProviders(route ? <RouteView /> :
    <DeletionGuard settings><SettingsPage /></DeletionGuard>, { initialPath: path })
  return requests
}

function fill(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

afterEach(() => {
  clearCsrfToken()
  vi.unstubAllGlobals()
})

describe('settings', () => {
  it('opens the actual settings from the mobile account menu and returns focus to the active section', async () => {
    setup('/chat', () => undefined, true)
    click('Открыть навигацию')
    const drawer = await screen.findByRole('dialog', { name: 'Боковая навигация' })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Меню пользователя' }))
    fireEvent.click(within(drawer).getByRole('link', { name: 'Настройки' }))
    const nav = await screen.findByRole('navigation', { name: 'Все настройки' })
    expect(drawer).not.toBeInTheDocument()
    expect(within(nav).getAllByRole('link')).toHaveLength(8)
    fireEvent.click(within(nav).getByRole('link', { name: 'Экспорт данных' }))
    expect(await screen.findByRole('heading', { name: 'Экспорт данных' })).toHaveFocus()
    const tabs = screen.getByRole('navigation', { name: 'Открытые вкладки' })
    expect(within(tabs).getByRole('button', { name: 'Экспорт данных' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByRole('link', { name: 'Все настройки' }))
    expect(within(nav).getByRole('link', { name: 'Экспорт данных' })).toHaveFocus()
  })

  it('keeps preferences unchanged after a failed save, validates time zones and cancels edits', async () => {
    const saved = { theme: 'system', locale: 'ru', timezone: 'UTC', tone: null, study_time: null }
    const writes: unknown[] = []
    setup('/settings#personalization', (path, method, body) => {
      if (path !== '/settings/me') return
      if (method === 'GET') return Response.json(saved)
      writes.push(body)
      return Response.json({ error: { code: 'RATE_LIMITED' } }, { status: 429 })
    })
    fireEvent.click(await screen.findByRole('radio', { name: 'Тёмная' }))
    fill(/^Язык/, 'zh')
    fill(/^Часовой пояс/, 'Missing/Zone')
    click('Сохранить')
    expect(screen.getByLabelText(/^Часовой пояс/)).toHaveFocus()
    expect(screen.getByLabelText(/^Часовой пояс/)).toHaveAttribute('aria-invalid', 'true')
    expect(writes).toEqual([])
    fill(/^Часовой пояс/, 'UTC')
    click('Сохранить')
    expect(await screen.findByRole('alert')).toHaveTextContent('Слишком много запросов')
    expect(writes).toEqual([{ theme: 'dark', locale: 'zh' }])
    expect(document.documentElement.lang).toBe('ru')
    expect(document.documentElement.dataset.theme).toBe('system')
    click('Отменить изменения')
    expect(screen.getByRole('radio', { name: 'Системная' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps an explicit settings path ahead of an unrelated fragment', async () => {
    setup('/settings/export#account', () => undefined)
    expect(await screen.findByRole('heading', { name: 'Экспорт данных' })).toBeVisible()
    expect(screen.queryByLabelText(/^Имя/)).toBeNull()
  })

  it('validates loaded preferences before rendering the form and supports retry', async () => {
    let bad = true
    setup('/settings#personalization', (path) => {
      if (path === '/settings/me') return Response.json({
        theme: bad ? 'unknown' : 'dark', locale: 'ru', timezone: 'UTC', tone: null, study_time: null,
      })
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось выполнить запрос')
    expect(screen.queryByRole('radio')).toBeNull()
    bad = false
    click('Повторить')
    expect(await screen.findByRole('radio', { name: 'Тёмная' })).toBeChecked()
  })

  it('uses the server plan and retains comparison when personal usage cannot load', async () => {
    let failed = true
    setup('/settings#plan', (path) => {
      if (path === '/billing/me' && !failed) return Response.json({
        plan: 'pro', usage: { tokens_used: null, tokens_limit: null, storage_used_bytes: 0,
          storage_limit_bytes: 4096, extra_chats_used: 6, extra_chats_limit: 4 },
      })
    })
    await screen.findByRole('alert')
    expect(screen.getByRole('link', { name: 'Сравнить тарифы' })).toHaveAttribute('href', '/plans')
    failed = false
    click('Повторить')
    await screen.findByRole('heading', { name: 'Ваш тариф — Pro' })
    expect(screen.getByText('6 из 4')).toBeInTheDocument()
    expect(screen.getAllByRole('progressbar')).toHaveLength(2)
    expect(screen.getByText(/Лимит превышен/)).toBeInTheDocument()
  })

  it('saves only changed preferences, then applies the server locale', async () => {
    const saved = { theme: 'system', locale: 'ru', timezone: 'Europe/Moscow', tone: null, study_time: null }
    const setupRequests = setup('/settings#personalization', (path, method, body) => {
      if (path === '/settings/me') return Response.json(method === 'PATCH' ? { ...saved, ...body } : saved)
    })
    await screen.findByLabelText('Язык')
    fill(/^Язык/, 'en')
    fill(/^Часовой пояс/, 'Asia/Yekaterinburg')
    fill(/^Тон общения/, 'supportive')
    fill(/^Время на учёбу/, 'h1_2')
    click('Сохранить')
    expect(await screen.findByText('Changes saved')).toBeInTheDocument()
    const request = setupRequests.mock.calls.find(([, options]) => options.method === 'PATCH')
    expect(JSON.parse(String(request?.[1].body))).toEqual({
      timezone: 'Asia/Yekaterinburg', tone: 'supportive', study_time: 'h1_2', locale: 'en',
    })
  })

  it('changes the display name and requires both codes before confirming the email', async () => {
    const requests = setup('/settings', (path) => {
      if (path === '/profile/me') return Response.json({
        display_name: 'Мария', username: 'student', avatar_id: 'avatar_1', plan: 'free', plan_badge: null,
        privacy_mode: 'private', share_url: null, theme_id: 'theme_default', background_id: null,
        frame_id: null, interests: [], primary_interest_area_id: null, showcase: [],
        achievements_available_count: 0, username_next_change_at: null,
      })
      if (path === '/settings/email-change') return Response.json({ change_id: 'change', expires_in: 600 })
      if (path === '/settings/email-change/confirm') return Response.json({ email_masked: 'm***@example.ru' })
    })
    await screen.findByDisplayValue('Student')
    fill(/^Имя/, 'Мария')
    click('Сохранить')
    await screen.findByText('Изменения сохранены')
    fill(/^Новый адрес/, 'student@example.ru')
    const secret = crypto.randomUUID()
    fill(/^Текущий пароль/, secret)
    click('Отправить коды')
    await screen.findByText(/Проверьте оба/)
    expect(screen.queryByDisplayValue(secret)).not.toBeInTheDocument()
    fill(/^Код с текущего/, '123456')
    fill(/^Код с нового/, '654321')
    click('Подтвердить')
    await screen.findByText('m***@example.ru')
    const confirm = requests.mock.calls.find(([url]) => url.endsWith('/confirm'))
    expect(JSON.parse(String(confirm?.[1].body))).toEqual({
      change_id: 'change', old_email_code: '123456', new_email_code: '654321',
    })
  })

  it('revokes a selected session and changes the password without sending a user id', async () => {
    let removed = false
    const requests = setup('/settings#security', (path, method) => {
      if (path === '/auth/sessions') return Response.json({ sessions: removed ? [] : [{
        id: 'other', current: false, user_agent: { browser: 'Firefox', os: 'Linux', device: 'desktop' },
      }] })
      if (path === '/auth/sessions/other' && method === 'DELETE') {
        removed = true
        return new Response(null, { status: 204 })
      }
      if (path === '/auth/password') return Response.json({ status: 'password_changed' })
    })
    await screen.findByText('Firefox · Linux')
    click('Завершить сеанс')
    click('Подтвердить')
    await waitFor(() => expect(screen.queryByText('Firefox · Linux')).not.toBeInTheDocument())
    const password = crypto.randomUUID()
    fill(/^Текущий пароль/, crypto.randomUUID())
    fill(/^Новый пароль/, password)
    fill(/^Повторите пароль/, password)
    click('Сменить пароль')
    await waitFor(() => expect(requests).toHaveBeenCalledWith(
      '/api/v1/auth/password', expect.objectContaining({ method: 'PUT' }),
    ))
    expect(removed).toBe(true)
  })

  it('offers opt-in only for an available provider document and revokes an AI consent', async () => {
    const writes: unknown[] = []
    const requests = setup('/settings/privacy', (path, method, body) => {
      if (method !== 'GET') {
        writes.push([path, method, body])
        return Response.json({})
      }
      if (path === '/privacy/consents') return Response.json({ consents: [{
        consent_type: 'ai_provider_processing', consent_id: 'consent', is_current: true,
        revocable: true, document_version: 'v0.1', accepted_at: '2025-01-01T00:00:00Z',
      }] })
      if (path.includes('/documents/cross_border_transfer?locale=ru&scope=claude')) return Response.json({
        document_type: 'cross_border_transfer', locale: 'ru', version: 'v0.2', content_markdown: '## Fixture',
      })
    })
    await screen.findByRole('button', { name: 'Прочитать документ' })
    click('Прочитать документ')
    expect(screen.getByRole('button', { name: 'Принять' })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    click('Принять')
    await waitFor(() => expect(writes).toContainEqual(['/privacy/consents', 'POST', {
      consent_type: 'cross_border_transfer', scope: 'claude', document_version: 'v0.2', accepted: true,
    }]))
    fireEvent.click(await screen.findByRole('button', { name: 'Отозвать согласие' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Отозвать согласие' }))
    await waitFor(() => expect(requests).toHaveBeenCalledWith('/api/v1/privacy/consents/ai_provider_processing',
      expect.objectContaining({ method: 'DELETE' })))
  })

  it('blocks edits across routes while scheduled, then lets the user cancel', async () => {
    let state: typeof none | typeof scheduled = none
    const requests = setup('/settings/delete', (path, method) => {
      if (path === '/privacy/deletion/step-up') return Response.json({ challenge_id: 'step-up' })
      if (path === '/privacy/deletion') {
        if (method === 'POST') state = scheduled
        if (method === 'DELETE') state = { ...none, status: 'cancelled' }
        return Response.json(state)
      }
    })
    await screen.findByText(/Через час/)
    click('Запросить удаление')
    const secret = crypto.randomUUID()
    fill(/^Текущий пароль/, secret)
    click('Получить код')
    await screen.findByRole('checkbox')
    fill(/^Код из письма/, '123456')
    const submit = within(screen.getByRole('dialog')).getByRole('button', { name: 'Запросить удаление' })
    expect(submit).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(submit)
    await screen.findByText(/только для чтения/)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    const request = requests.mock.calls.find(([url, opts]) => url.endsWith('/deletion') && opts.method === 'POST')
    expect(JSON.parse(String(request?.[1].body))).toEqual({
      current_password: secret, challenge_id: 'step-up', second_factor_code: '123456', confirm: true,
    })
    click('Отменить удаление')
    await screen.findByText('Удаление аккаунта отменено.')
    expect(screen.getByRole('navigation')).toBeInTheDocument()
  })

  it('scrubs cancellation tokens, waits for confirmation and never stores them', async () => {
    const token = crypto.randomUUID()
    const requests = setup('/settings/delete?cancel_token=' + token, (path) => {
      if (path === '/privacy/deletion/cancel') return Response.json({ status: 'cancelled' })
    }, true)
    expect(requests).not.toHaveBeenCalled()
    expect(window.location.search).toBe('')
    click('Подтвердить')
    await screen.findByText('Удаление аккаунта отменено.')
    expect(Object.values(window.localStorage)).not.toContain(token)
    expect(Object.values(window.sessionStorage)).not.toContain(token)
  })

  it('keeps export links single use, behind password entry and on the storage origin', async () => {
    const url = '/api/v1/storage/export/download/' + crypto.randomUUID()
    let valid = true
    setup('/settings/export', (path) => {
      if (path === '/storage/export') return Response.json({ export_id: 'id', status: 'queued' })
      if (path === '/storage/export/id') return Response.json({ export_id: 'id', status: 'ready' })
      if (path.endsWith('/download-link')) return Response.json({
        download_url: valid ? url : 'https://example.org/', expires_at: '2099-01-01T00:00:00Z',
      })
    })
    await screen.findByText(/Архив ZIP/)
    click('Экспорт данных')
    click('Создать архив')
    await screen.findByText('Готов', undefined, { timeout: 3000 })
    fill(/^Текущий пароль/, crypto.randomUUID())
    click('Получить одноразовую ссылку')
    expect(await screen.findByRole('link', { name: 'Скачать архив' })).toHaveAttribute('href', url)
    expect(Object.values(window.localStorage)).not.toContain(url)
    valid = false
    await expect(requestExportLink('id', crypto.randomUUID())).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
})
