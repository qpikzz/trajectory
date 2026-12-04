import commonEn from '../locales/en/common.json'
import commonRu from '../locales/ru/common.json'
import commonZh from '../locales/zh/common.json'

export const LOCALE_STORAGE_KEY = 'trajectory.locale'

export const catalogs = {
  ru: { common: commonRu },
  en: { common: commonEn },
  zh: { common: commonZh },
} as const

export type Locale = keyof typeof catalogs

export type TranslationParams = Record<string, string | number>

export type Translate = (key: string, params?: TranslationParams) => string

const localeOrder = Object.keys(catalogs) as Locale[]

export function isLocale(value: string | null | undefined): value is Locale {
  return value !== null && value !== undefined && localeOrder.includes(value as Locale)
}

export function detectLocale(): Locale {
  if (typeof window === 'undefined') {
    return 'ru'
  }

  const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY)
  if (isLocale(stored)) {
    return stored
  }

  const languages = window.navigator.languages?.length
    ? window.navigator.languages
    : [window.navigator.language]

  for (const language of languages) {
    const base = language.toLowerCase().split('-')[0]
    if (isLocale(base)) {
      return base
    }
  }

  return 'ru'
}

function readPath(source: unknown, path: string[]): unknown {
  return path.reduce<unknown>((current, segment) => {
    if (current !== null && typeof current === 'object' && segment in current) {
      return (current as Record<string, unknown>)[segment]
    }
    return undefined
  }, source)
}

function interpolate(message: string, params?: TranslationParams): string {
  if (!params) {
    return message
  }

  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  )
}

export function translate(
  locale: Locale,
  key: string,
  params?: TranslationParams,
): string {
  const segments = key.split('.')
  const localMessage = readPath(catalogs[locale], segments)
  const fallbackMessage = readPath(catalogs.ru, segments)
  const message =
    typeof localMessage === 'string'
      ? localMessage
      : typeof fallbackMessage === 'string'
        ? fallbackMessage
        : key

  return interpolate(message, params)
}
