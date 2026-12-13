export const SIDEBAR_ITEM_SELECTOR = '[data-sidebar-item]'
export const SIDEBAR_LABEL_SELECTOR = '[data-sidebar-label]'
export const SIDEBAR_ICON_SELECTOR = '[data-sidebar-icon]'

function toPixels(value: string | undefined) {
  const parsed = Number.parseFloat(value ?? '')
  return Number.isFinite(parsed) ? parsed : 0
}

function intrinsicWidth(element: HTMLElement) {
  return Math.max(element.scrollWidth, element.getBoundingClientRect().width)
}

function horizontalPadding(style: CSSStyleDeclaration) {
  return toPixels(style.paddingLeft) + toPixels(style.paddingRight)
}

export function measureSidebarFitWidth(aside: HTMLElement): number {
  const items = Array.from(
    aside.querySelectorAll<HTMLElement>(SIDEBAR_ITEM_SELECTOR),
  )

  if (items.length === 0) {
    return 0
  }

  const asidePadding = horizontalPadding(getComputedStyle(aside))
  let widest = 0

  for (const item of items) {
    const itemStyle = getComputedStyle(item)
    const label = item.querySelector<HTMLElement>(SIDEBAR_LABEL_SELECTOR)
    const labelWidth = label ? intrinsicWidth(label) : 0
    const icons = Array.from(
      item.querySelectorAll<HTMLElement>(SIDEBAR_ICON_SELECTOR),
    )
    const iconWidth = icons.reduce(
      (total, icon) => total + icon.getBoundingClientRect().width,
      0,
    )
    const gap = toPixels(itemStyle.columnGap || itemStyle.gap)

    const itemWidth =
      labelWidth + iconWidth + gap + horizontalPadding(itemStyle)

    let ancestorPadding = 0
    let parent = item.parentElement

    while (parent && parent !== aside) {
      ancestorPadding += horizontalPadding(getComputedStyle(parent))
      parent = parent.parentElement
    }

    widest = Math.max(widest, itemWidth + ancestorPadding)
  }

  const total = widest + asidePadding
  return Number.isFinite(total) && total > 0 ? Math.ceil(total) : 0
}
