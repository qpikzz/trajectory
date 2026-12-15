import { fireEvent, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '../../test/render'
import type { FileIconId } from './file-icons'
import { FileIconPicker } from './FileIconPicker'

function Harness() {
  const [value, setValue] = useState<FileIconId>('fileText')
  return (
    <>
      <FileIconPicker value={value} onChange={setValue} />
      <p data-testid="selected-icon">{value}</p>
    </>
  )
}

describe('FileIconPicker', () => {
  it('selects a base icon without charging coins', () => {
    renderWithProviders(<Harness />, { locale: 'en' })

    expect(screen.getByText('Coins: 200')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Science' }))

    expect(screen.getByTestId('selected-icon')).toHaveTextContent('flask')
    expect(screen.getByText('Coins: 200')).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('buys a premium icon and keeps the balance in localStorage', () => {
    renderWithProviders(<Harness />, { locale: 'en' })

    fireEvent.click(screen.getByRole('button', { name: 'Star, 30 coins' }))
    const dialog = screen.getByRole('dialog', { name: 'Unlock icon' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Buy icon' }))

    expect(screen.getByTestId('selected-icon')).toHaveTextContent('star')
    expect(screen.getByText('Coins: 170')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Star' })).toHaveTextContent('Owned')
    expect(JSON.parse(window.localStorage.getItem('trajectory.storage.icon-shop.v1') ?? '{}')).toMatchObject({
      balance: 170,
      owned: ['star'],
    })
  })

  it('blocks a purchase when the balance is too low', () => {
    window.localStorage.setItem('trajectory.storage.icon-shop.v1', JSON.stringify({
      balance: 0,
      owned: [],
    }))
    renderWithProviders(<Harness />, { locale: 'en' })

    fireEvent.click(screen.getByRole('button', { name: 'Crown, 45 coins' }))
    const dialog = screen.getByRole('dialog', { name: 'Unlock icon' })

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Not enough coins for this icon.')
    expect(within(dialog).getByRole('button', { name: 'Buy icon' })).toBeDisabled()
  })
})
