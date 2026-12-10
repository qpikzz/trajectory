import { afterEach, describe, expect, it } from 'vitest'
import { measureSidebarFitWidth } from './sidebar-metrics'

afterEach(() => {
  document.body.innerHTML = ''
})

function makeIcon(width: number) {
  const icon = document.createElement('svg')
  icon.setAttribute('data-sidebar-icon', '')
  icon.getBoundingClientRect = () => ({ width } as DOMRect)
  return icon
}

function makeLabel(width: number) {
  const label = document.createElement('span')
  label.setAttribute('data-sidebar-label', '')
  Object.defineProperty(label, 'scrollWidth', {
    configurable: true,
    value: width,
  })
  return label
}

function makeSidebar() {
  const aside = document.createElement('aside')
  aside.style.paddingLeft = '8px'
  aside.style.paddingRight = '8px'
  document.body.append(aside)
  return aside
}

describe('measureSidebarFitWidth', () => {
  it('returns the min width that fits every label with its icon and paddings', () => {
    const aside = makeSidebar()
    const nav = document.createElement('nav')
    nav.style.paddingLeft = '4px'
    nav.style.paddingRight = '4px'

    const item = document.createElement('a')
    item.setAttribute('data-sidebar-item', '')
    item.style.paddingLeft = '12px'
    item.style.paddingRight = '12px'
    item.style.columnGap = '12px'
    item.append(makeIcon(20), makeLabel(90))

    const wideItem = item.cloneNode(false) as HTMLElement
    wideItem.style.paddingLeft = '12px'
    wideItem.style.paddingRight = '12px'
    wideItem.style.columnGap = '12px'
    wideItem.append(makeIcon(20), makeLabel(130))
    wideItem.setAttribute('data-sidebar-item', '')

    nav.append(item, wideItem)
    aside.append(nav)

    expect(measureSidebarFitWidth(aside)).toBe(
      130 + 20 + 12 + 24 + 8 + 16,
    )
  })

  it('supports text-only items without an icon', () => {
    const aside = makeSidebar()
    const title = document.createElement('p')
    title.setAttribute('data-sidebar-item', '')
    title.style.paddingLeft = '12px'
    title.style.paddingRight = '12px'
    title.append(makeLabel(100))
    aside.append(title)

    expect(measureSidebarFitWidth(aside)).toBe(100 + 24 + 16)
  })

  it('returns 0 when nothing can be measured', () => {
    expect(measureSidebarFitWidth(makeSidebar())).toBe(0)
  })
})
