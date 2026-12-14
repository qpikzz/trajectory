import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const tokensPath = resolve(scriptDirectory, '../src/styles/tokens.css')
const source = readFileSync(tokensPath, 'utf8')

function extractBlock(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`))
  if (!match) {
    throw new Error(`Could not find block ${selector}`)
  }
  return match[1]
}

function parseTokens(block) {
  const tokens = new Map()
  const pattern = /--([a-z0-9-]+)\s*:\s*([^;]+);/gi
  let match
  while ((match = pattern.exec(block)) !== null) {
    tokens.set(match[1], match[2].trim())
  }
  return tokens
}

function resolveToken(tokens, name, stack = []) {
  if (stack.includes(name)) {
    throw new Error(`Circular token reference: ${[...stack, name].join(' -> ')}`)
  }
  const raw = tokens.get(name)
  if (!raw) {
    throw new Error(`Unknown token --${name}`)
  }
  const reference = raw.match(/^var\(--([a-z0-9-]+)\)$/i)
  if (reference) {
    return resolveToken(tokens, reference[1], [...stack, name])
  }

  if (raw.includes('var(--')) {
    return raw.replace(/var\(--([a-z0-9-]+)\)/gi, (_, tokenName) =>
      resolveToken(tokens, tokenName, [...stack, name]),
    )
  }

  return raw
}

function parseColor(value) {
  const hex = value.match(/^#([0-9a-f]{3,8})$/i)
  if (hex) {
    const digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      const channels = digits
        .split('')
        .map((digit) => parseInt(digit + digit, 16))
      return [
        channels[0],
        channels[1],
        channels[2],
        digits.length === 4 ? channels[3] / 255 : 1,
      ]
    }
    if (digits.length === 6 || digits.length === 8) {
      const channels = digits
        .match(/.{2}/g)
        .map((pair) => parseInt(pair, 16))
      return [
        channels[0],
        channels[1],
        channels[2],
        digits.length === 8 ? channels[3] / 255 : 1,
      ]
    }
  }

  const rgba = value.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  )
  if (rgba) {
    return [
      Number(rgba[1]),
      Number(rgba[2]),
      Number(rgba[3]),
      rgba[4] === undefined ? 1 : Number(rgba[4]),
    ]
  }

  const mix = value.match(
    /^color-mix\(\s*in srgb,\s*(#[0-9a-f]{6})\s+([\d.]+)%,\s*(#[0-9a-f]{6})\s*\)$/i,
  )
  if (mix) {
    const first = parseColor(mix[1])
    const second = parseColor(mix[3])
    const weight = Number(mix[2]) / 100
    return [
      first[0] * weight + second[0] * (1 - weight),
      first[1] * weight + second[1] * (1 - weight),
      first[2] * weight + second[2] * (1 - weight),
      1,
    ]
  }

  throw new Error(`Unsupported color value: ${value}`)
}

function composite(foreground, background) {
  const alpha = foreground[3]
  return [
    foreground[0] * alpha + background[0] * (1 - alpha),
    foreground[1] * alpha + background[1] * (1 - alpha),
    foreground[2] * alpha + background[2] * (1 - alpha),
    1,
  ]
}

function luminance(color) {
  const channels = color.slice(0, 3).map((channel) => {
    const normalized = channel / 255
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrast(foreground, background) {
  const first = luminance(foreground)
  const second = luminance(background)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

function tokenColor(tokens, name) {
  return parseColor(resolveToken(tokens, name))
}

const light = parseTokens(extractBlock(':root'))
const dark = new Map([...light, ...parseTokens(extractBlock(':root[data-theme="dark"]'))])

const text = 4.5
const graphics = 3

const pairs = [
  ['light', 'ink', 'bg-base', text],
  ['light', 'ink', 'surface', text],
  ['light', 'ink-2', 'bg-base', text],
  ['light', 'ink-muted', 'bg-base', text],
  ['light', 'ink-muted', 'surface', text],
  ['light', 'ink-2', 'bg-raised', text],
  ['light', 'ink-muted', 'bg-raised', text],
  ['light', 'ink-on-teal', 'teal-500', text],
  ['light', 'on-navy', 'brand-navy', text],
  ['light', 'teal-500', 'bg-base', text],
  ['light', 'teal-500', 'surface', text],
  ['light', 'coral-700', 'bg-base', text],
  ['light', 'coral-700', 'coral-100', text],
  ['light', 'slate-700', 'bg-base', text],
  ['light', 'ink', 'slate-100', text],
  ['light', 'teal-500', 'teal-100', text],
  ['light', 'success', 'bg-base', text],
  ['light', 'warning', 'bg-base', text],
  ['light', 'warning', 'warning-100', text],
  ['light', 'error', 'bg-base', text],
  ['light', 'error', 'error-100', text],
  ['light', 'ink', 'coin', text],
  ['light', 'ink-on-accent', 'coral-500', text],
  ['light', 'ink-on-accent', 'accent-hover', text],
  ['light', 'ink-on-teal', 'primary-hover', text],
  ['light', 'ink-on-teal', 'primary-active', text],
  ['light', 'border', 'surface', graphics],
  ['light', 'border', 'bg-base', graphics],
  ['light', 'coral-600', 'bg-base', graphics],
  ['light', 'slate-500', 'bg-base', graphics],
  ['light', 'green-500', 'bg-base', graphics],
  ['light', 'amber-500', 'bg-base', graphics],
  ['light', 'purple-500', 'bg-base', graphics],
  ['dark', 'ink', 'bg-base', text],
  ['dark', 'ink-muted', 'bg-raised', text],
  ['dark', 'ink-on-teal', 'teal-500', text],
  ['dark', 'teal-500', 'teal-100', text],
  ['dark', 'on-navy', 'brand-navy', text],
  ['dark', 'ink', 'surface', text],
  ['dark', 'ink-2', 'bg-base', text],
  ['dark', 'ink-muted', 'bg-base', text],
  ['dark', 'ink-muted', 'surface', text],
  ['dark', 'teal-500', 'bg-base', text],
  ['dark', 'teal-500', 'surface', text],
  ['dark', 'bg-base', 'teal-500', text],
  ['dark', 'coral-500', 'bg-base', text],
  ['dark', 'coral-500', 'surface', text],
  ['dark', 'ink-on-accent', 'coral-500', text],
  ['dark', 'ink-on-accent', 'accent-hover', text],
  ['dark', 'success', 'surface', text],
  ['dark', 'warning', 'surface', text],
  ['dark', 'error', 'surface', text],
  ['dark', 'purple-500', 'surface', text],
  ['dark', 'slate-500', 'surface', text],
  ['dark', 'ink-on-teal', 'primary-hover', text],
  ['dark', 'ink-on-teal', 'primary-active', text],
  ['dark', 'border', 'surface', graphics],
]

const failures = []

for (const [theme, foreground, background, minimum] of pairs) {
  const tokens = theme === 'light' ? light : dark
  const ratio = contrast(tokenColor(tokens, foreground), tokenColor(tokens, background))
  if (ratio + 0.005 < minimum) {
    failures.push(
      `${theme}: --${foreground} on --${background} is ${ratio.toFixed(2)}:1, expected at least ${minimum}:1`,
    )
  }
}

const lightGlass = composite(tokenColor(light, 'glass-bg'), tokenColor(light, 'bg-base'))
const glassRatio = contrast(tokenColor(light, 'ink'), lightGlass)
if (glassRatio + 0.005 < text) {
  failures.push(
    `light: --ink on glass is ${glassRatio.toFixed(2)}:1, expected at least ${text}:1`,
  )
}

const darkGlass = composite(tokenColor(dark, 'glass-bg'), tokenColor(dark, 'bg-base'))
const glassPairs = [
  ['light', lightGlass, 'ink-2', text],
  ['dark', darkGlass, 'ink', text],
  ['dark', darkGlass, 'ink-2', text],
]
for (const [theme, background, foreground, minimum] of glassPairs) {
  const ratio = contrast(tokenColor(theme === 'dark' ? dark : light, foreground), background)
  if (ratio + 0.005 < minimum) {
    failures.push(
      `${theme}: --${foreground} on glass is ${ratio.toFixed(2)}:1, expected at least ${minimum}:1`,
    )
  }
}

const white = [255, 255, 255, 1]
const whitePairs = [
  ['light', 'teal-500', text],
  ['light', 'teal-600', text],
  ['light', 'error', text],
]
for (const [theme, background, minimum] of whitePairs) {
  const tokens = theme === 'light' ? light : dark
  const ratio = contrast(white, tokenColor(tokens, background))
  if (ratio + 0.005 < minimum) {
    failures.push(
      `${theme}: white on --${background} is ${ratio.toFixed(2)}:1, expected at least ${minimum}:1`,
    )
  }
}

const forbidden = [
  ['light', 'coral-500', 'bg-base', text],
  ['light', 'slate-300', 'bg-base', text],
  ['light', 'success', 'success-100', text],
]
for (const [theme, foreground, background, maximum] of forbidden) {
  const tokens = theme === 'light' ? light : dark
  const ratio = contrast(tokenColor(tokens, foreground), tokenColor(tokens, background))
  if (ratio >= maximum) {
    failures.push(
      `${theme}: forbidden pair --${foreground} on --${background} reaches ${ratio.toFixed(2)}:1`,
    )
  }
}

const forbiddenWhiteCoral = contrast(white, tokenColor(light, 'coral-500'))
if (forbiddenWhiteCoral >= text) {
  failures.push(
    `light: forbidden pair white on --coral-500 reaches ${forbiddenWhiteCoral.toFixed(2)}:1`,
  )
}

const forbiddenDarkWhiteTeal = contrast(white, tokenColor(dark, 'teal-500'))
if (forbiddenDarkWhiteTeal >= text) {
  failures.push(
    `dark: forbidden pair white on --teal-500 reaches ${forbiddenDarkWhiteTeal.toFixed(2)}:1`,
  )
}

if (failures.length > 0) {
  console.error('Contrast check failed:')
  for (const failure of failures) {
    console.error(`- ${failure}`)
  }
  process.exit(1)
}

console.log(
  `Contrast check passed for ${pairs.length + whitePairs.length} required pairs.`,
)
