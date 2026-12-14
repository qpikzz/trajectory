import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ChatsProvider } from '../../pages/chat/ChatsProvider'
import { renderWithProviders } from '../../test/render'
import { Sidebar } from './Sidebar'

describe('Sidebar', () => {
  it('renders the navigation panels and a search action', () => {
    const onOpenSearch = vi.fn()
    renderWithProviders(
      <Sidebar
        activePath="/"
        onNavigate={vi.fn(() => true)}
        onOpenSearch={onOpenSearch}
      />,
    )

    const tabs = screen.getByRole('tablist', { name: 'Режимы навигации' })
    const modes = within(tabs).getAllByRole('tab')
    expect(modes).toHaveLength(3)
    expect(modes.every((tab) => tab.textContent === '')).toBe(true)
    expect(tabs).toHaveClass('contents')
    expect(within(tabs).getByRole('tab', { name: 'Элементы' })).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'Хранилище' })).toHaveAttribute('title', 'Хранилище')

    const search = screen.getByRole('button', { name: 'Поиск' })
    expect(search).toHaveAttribute('aria-haspopup', 'dialog')
    fireEvent.click(search)
    expect(onOpenSearch).toHaveBeenCalledTimes(1)

    expect(screen.getByRole('link', { name: 'Главная' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Расписание' })).toHaveAttribute('href', '/schedule')
    expect(screen.getByRole('link', { name: 'Предметы' })).toHaveAttribute('href', '/subjects')
    expect(screen.getByRole('link', { name: 'Статистика' })).toHaveAttribute('href', '/progress')

    const nav = screen.getByRole('navigation', { name: 'Боковая навигация' })
    expect(within(nav).getAllByRole('link')).toHaveLength(4)
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Главная', 'Расписание', 'Предметы', 'Статистика'])
    expect(within(nav).queryByText('Основное')).toBeNull()
    expect(within(nav).queryByText('Учёба')).toBeNull()
    expect(within(nav).queryByRole('link', { name: 'Проверка знаний' })).toBeNull()
    expect(within(nav).queryByRole('link', { name: 'Импорт программы' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Достижения' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Профиль' })).toBeNull()
  })

  it('changes modes with one tab stop and wraps keyboard focus within this sidebar', () => {
    const onNavigate = vi.fn(() => true)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      mentor_chat: { id: 'mentor', name_key: 'chat.mentor.name' },
      chats: [],
    })))
    renderWithProviders(
      <ChatsProvider>
        <Sidebar activePath="/" onNavigate={onNavigate} />
      </ChatsProvider>,
    )
    const [study, storage, chats] = screen.getAllByRole('tab')
    expect(study.tabIndex).toBe(0)
    expect(storage.tabIndex).toBe(-1)
    expect(chats.tabIndex).toBe(-1)
    study.focus()
    fireEvent.keyDown(study, { key: 'ArrowRight' })
    expect(storage).toHaveFocus()
    expect(storage).toHaveAttribute('aria-selected', 'true')
    expect(storage.getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id)
    fireEvent.keyDown(storage, { key: 'End' })
    expect(chats).toHaveFocus()
    fireEvent.keyDown(chats, { key: 'ArrowRight' })
    expect(study).toHaveFocus()
    fireEvent.keyDown(study, { key: 'ArrowLeft' })
    expect(chats).toHaveFocus()
    fireEvent.keyDown(chats, { key: 'Home' })
    expect(study).toHaveFocus()
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('keeps schedule selected on the weekly plan and distinguishes study from results', () => {
    renderWithProviders(<Sidebar activePath="/plan" onNavigate={() => true} />)
    expect(screen.getByText('Учёба')).toBeVisible()
    expect(screen.getByText('Результаты')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Расписание' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Главная' })).not.toHaveAttribute('aria-current')
  })

  it('renders the four mode buttons in a single row at full width', () => {
    const { container } = renderWithProviders(
      <Sidebar activePath="/" onNavigate={vi.fn(() => true)} width={264} />,
    )

    const modes = container.querySelector<HTMLElement>('[data-sidebar-modes]')

    expect(modes).toHaveAttribute('data-modes-layout', 'row')
    expect(modes).toHaveClass('grid', 'grid-cols-4')
    expect(modes?.querySelectorAll('button')).toHaveLength(4)
  })

  it('regroups the mode buttons into a 2x2 grid when the sidebar narrows', () => {
    const { container } = renderWithProviders(
      <Sidebar activePath="/" onNavigate={vi.fn(() => true)} width={210} />,
    )

    const modes = container.querySelector<HTMLElement>('[data-sidebar-modes]')

    expect(modes).toHaveAttribute('data-modes-layout', 'two-column')
    expect(modes).toHaveClass('grid', 'grid-cols-2')
  })

  it('stacks the mode buttons into one column with a separator when collapsed', () => {
    const { container } = renderWithProviders(
      <Sidebar
        activePath="/"
        collapsed
        width={72}
        onNavigate={vi.fn(() => true)}
      />,
    )

    const modes = container.querySelector<HTMLElement>('[data-sidebar-modes]')

    expect(modes).toHaveAttribute('data-modes-layout', 'column')
    expect(modes).toHaveClass('flex', 'flex-col', 'items-center', 'border-b')
    expect(modes?.querySelectorAll('button')).toHaveLength(4)
    for (const button of modes?.querySelectorAll('button') ?? []) {
      expect(button).toHaveClass('size-11')
    }
  })

  it('expands the collapsed sidebar when a mode is selected', () => {
    const onExpand = vi.fn()

    renderWithProviders(
      <Sidebar
        activePath="/"
        collapsed
        width={72}
        onNavigate={vi.fn(() => true)}
        onExpand={onExpand}
      />,
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Хранилище' }))
    expect(onExpand).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('tab', { name: 'Хранилище' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('keeps the active panel reachable from the collapsed rail', () => {
    const onNavigate = vi.fn(() => true)
    const { container } = renderWithProviders(
      <Sidebar
        activePath="/"
        collapsed
        width={72}
        onNavigate={onNavigate}
      />,
    )

    const rail = container.querySelector<HTMLElement>('[data-sidebar-rail]')
    expect(rail?.querySelectorAll('a')).toHaveLength(4)

    fireEvent.click(within(rail as HTMLElement).getByTitle('Расписание'))
    expect(onNavigate).toHaveBeenCalledWith('/schedule')
  })

  it('marks items, labels and icons for content width measurement', () => {
    const { container } = renderWithProviders(
      <Sidebar activePath="/" onNavigate={vi.fn(() => true)} />,
    )

    const aside = container.querySelector('aside')
    expect(aside).not.toBeNull()

    const items = aside?.querySelectorAll('[data-sidebar-item]') ?? []
    const labels = aside?.querySelectorAll('[data-sidebar-label]') ?? []
    const icons = aside?.querySelectorAll('[data-sidebar-icon]') ?? []

    expect(items).toHaveLength(4)
    expect(labels).toHaveLength(items.length)
    expect(icons).toHaveLength(items.length)
  })

  it('navigates on link click and calls the after-navigate hook', () => {
    const onNavigate = vi.fn(() => true)
    const onAfterNavigate = vi.fn()

    renderWithProviders(
      <Sidebar
        activePath="/"
        onNavigate={onNavigate}
        onAfterNavigate={onAfterNavigate}
      />,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Расписание' }))
    expect(onNavigate).toHaveBeenCalledWith('/schedule')
    expect(onAfterNavigate).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('tab', { name: 'Хранилище' }))
    expect(screen.queryByRole('link', { name: 'Открыть хранилище' })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Новая заметка' }))
    expect(onNavigate).toHaveBeenLastCalledWith('/storage?new=note')
  })

  it('does not call the after-navigate hook when navigation is blocked', () => {
    const onNavigate = vi.fn(() => false)
    const onAfterNavigate = vi.fn()

    renderWithProviders(
      <Sidebar
        activePath="/"
        onNavigate={onNavigate}
        onAfterNavigate={onAfterNavigate}
      />,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Статистика' }))
    expect(onNavigate).toHaveBeenCalledWith('/progress')
    expect(onAfterNavigate).not.toHaveBeenCalled()
  })
})
