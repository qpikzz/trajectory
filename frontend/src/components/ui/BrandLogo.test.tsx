import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import en from '../../locales/en/common.json'
import ru from '../../locales/ru/common.json'
import zh from '../../locales/zh/common.json'
import { renderWithProviders } from '../../test/render'
import { BrandLogo } from './BrandLogo'

describe('BrandLogo', () => {
  it('renders the product name from the brand.name key', () => {
    renderWithProviders(<BrandLogo />)

    expect(screen.getByText(ru.brand.name)).toBeInTheDocument()
  })

  it('defines the same brand.name key in every locale', () => {
    expect(en.brand.name).toBe(ru.brand.name)
    expect(zh.brand.name).toBe(ru.brand.name)
  })
})
