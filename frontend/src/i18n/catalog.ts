import { authEntryCatalogs } from './auth-entry-catalogs'
import adminEn from '../locales/en/admin.json'
import appEn from '../locales/en/app.json'
import authEn from '../locales/en/auth.json'
import billingEn from '../locales/en/billing.json'
import catalogEn from '../locales/en/catalog.json'
import chatEn from '../locales/en/chat.json'
import commonEn from '../locales/en/common.json'
import guideEn from '../locales/en/guide.json'
import knowledgeEn from '../locales/en/knowledge.json'
import dashboardEn from '../locales/en/dashboard.json'
import onboardingEn from '../locales/en/onboarding.json'
import planEn from '../locales/en/plan.json'
import privacyEn from '../locales/en/privacy.json'
import profileEn from '../locales/en/profile.json'
import settingsEn from '../locales/en/settings.json'
import scheduleEn from '../locales/en/schedule.json'
import storageEn from '../locales/en/storage.json'
import weeklyPlanEn from '../locales/en/weekly-plan.json'
import curriculumEn from '../locales/en/curriculum.json'
import achievementsEn from '../locales/en/achievements.json'
import shopEn from '../locales/en/shop.json'
import adminRu from '../locales/ru/admin.json'
import appRu from '../locales/ru/app.json'
import authRu from '../locales/ru/auth.json'
import billingRu from '../locales/ru/billing.json'
import catalogRu from '../locales/ru/catalog.json'
import chatRu from '../locales/ru/chat.json'
import commonRu from '../locales/ru/common.json'
import guideRu from '../locales/ru/guide.json'
import knowledgeRu from '../locales/ru/knowledge.json'
import dashboardRu from '../locales/ru/dashboard.json'
import onboardingRu from '../locales/ru/onboarding.json'
import planRu from '../locales/ru/plan.json'
import privacyRu from '../locales/ru/privacy.json'
import profileRu from '../locales/ru/profile.json'
import settingsRu from '../locales/ru/settings.json'
import scheduleRu from '../locales/ru/schedule.json'
import storageRu from '../locales/ru/storage.json'
import weeklyPlanRu from '../locales/ru/weekly-plan.json'
import curriculumRu from '../locales/ru/curriculum.json'
import achievementsRu from '../locales/ru/achievements.json'
import shopRu from '../locales/ru/shop.json'
import adminZh from '../locales/zh/admin.json'
import appZh from '../locales/zh/app.json'
import authZh from '../locales/zh/auth.json'
import billingZh from '../locales/zh/billing.json'
import catalogZh from '../locales/zh/catalog.json'
import chatZh from '../locales/zh/chat.json'
import commonZh from '../locales/zh/common.json'
import guideZh from '../locales/zh/guide.json'
import knowledgeZh from '../locales/zh/knowledge.json'
import dashboardZh from '../locales/zh/dashboard.json'
import onboardingZh from '../locales/zh/onboarding.json'
import planZh from '../locales/zh/plan.json'
import privacyZh from '../locales/zh/privacy.json'
import profileZh from '../locales/zh/profile.json'
import settingsZh from '../locales/zh/settings.json'
import scheduleZh from '../locales/zh/schedule.json'
import notesEn from '../locales/en/notes.json'
import notesRu from '../locales/ru/notes.json'
import notesZh from '../locales/zh/notes.json'
import storageZh from '../locales/zh/storage.json'
import weeklyPlanZh from '../locales/zh/weekly-plan.json'
import curriculumZh from '../locales/zh/curriculum.json'
import achievementsZh from '../locales/zh/achievements.json'
import shopZh from '../locales/zh/shop.json'

export const LOCALE_STORAGE_KEY = 'trajectory.locale'

export const catalogs = {
  ru: {
    admin: adminRu,
    common: commonRu,
    guide: guideRu,
    knowledge: knowledgeRu,
    app: appRu,
    dashboard: dashboardRu,
    auth: authRu,
    billing: billingRu,
    catalog: catalogRu,
    onboarding: onboardingRu,
    plan: planRu,
    privacy: privacyRu,
    profile: profileRu,
    notes: notesRu,
    storage: storageRu,
    chat: chatRu,
    settings: settingsRu,
    schedule: scheduleRu,
    weeklyPlan: weeklyPlanRu,
    curriculum: curriculumRu,
    achievements: achievementsRu,
    shop: shopRu,
  },
  en: {
    admin: adminEn,
    common: commonEn,
    guide: guideEn,
    knowledge: knowledgeEn,
    app: appEn,
    dashboard: dashboardEn,
    auth: authEn,
    billing: billingEn,
    catalog: catalogEn,
    onboarding: onboardingEn,
    plan: planEn,
    privacy: privacyEn,
    profile: profileEn,
    notes: notesEn,
    storage: storageEn,
    chat: chatEn,
    settings: settingsEn,
    schedule: scheduleEn,
    weeklyPlan: weeklyPlanEn,
    curriculum: curriculumEn,
    achievements: achievementsEn,
    shop: shopEn,
  },
  zh: {
    admin: adminZh,
    common: commonZh,
    guide: guideZh,
    knowledge: knowledgeZh,
    app: appZh,
    dashboard: dashboardZh,
    auth: authZh,
    billing: billingZh,
    catalog: catalogZh,
    onboarding: onboardingZh,
    plan: planZh,
    privacy: privacyZh,
    profile: profileZh,
    notes: notesZh,
    storage: storageZh,
    chat: chatZh,
    settings: settingsZh,
    schedule: scheduleZh,
    weeklyPlan: weeklyPlanZh,
    curriculum: curriculumZh,
    achievements: achievementsZh,
    shop: shopZh,
  },
} as const

export type Locale = keyof typeof catalogs

export const supportedLocales = Object.keys(catalogs) as Locale[]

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

function isPluralTable(value: unknown): value is Record<string, string> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
  )
}

function pluralMessage(
  locale: Locale,
  table: Record<string, string>,
  params?: TranslationParams,
): string | undefined {
  if (typeof params?.count !== 'number') {
    return undefined
  }

  const category = new Intl.PluralRules(locale).select(params.count)
  return table[category] ?? table.other
}

export function translate(
  locale: Locale,
  key: string,
  params?: TranslationParams,
): string {
  const segments = key.split('.')
  const localMessage = readPath(catalogs[locale], segments)
    ?? readPath(authEntryCatalogs[locale], segments)
  const fallbackMessage = readPath(catalogs.ru, segments)
    ?? readPath(authEntryCatalogs.ru, segments)

  if (isPluralTable(localMessage) || isPluralTable(fallbackMessage)) {
    const table = isPluralTable(localMessage) ? localMessage : fallbackMessage
    const message = pluralMessage(locale, table as Record<string, string>, params)
    if (message !== undefined) {
      return interpolate(message, params)
    }
  }

  const message =
    typeof localMessage === 'string'
      ? localMessage
      : typeof fallbackMessage === 'string'
        ? fallbackMessage
        : key

  return interpolate(message, params)
}
