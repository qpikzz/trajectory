export interface AccountValues {
  email: string
  username: string
  display_name: string
  password: string
  password_confirm: string
  pd_consent: boolean
  terms_accepted: boolean
  ai_provider_consent: boolean
  honeypot: string
}

export type RegistrationErrors = Partial<Record<keyof AccountValues, string>>

export const initialAccountValues: AccountValues = {
  email: '',
  username: '',
  display_name: '',
  password: '',
  password_confirm: '',
  pd_consent: false,
  terms_accepted: false,
  ai_provider_consent: false,
  honeypot: '',
}

export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 128
export const AGE_MIN = 14
export const AGE_MAX = 100

export interface PasswordRuleState {
  length: boolean
  digit: boolean
  upper: boolean
  lower: boolean
  special: boolean
}

export function passwordRuleState(password: string): PasswordRuleState {
  const characters = Array.from(password)
  return {
    length: characters.length >= PASSWORD_MIN_LENGTH && characters.length <= PASSWORD_MAX_LENGTH,
    digit: /\p{Nd}/u.test(password),
    upper: /\p{Lu}/u.test(password),
    lower: /\p{Ll}/u.test(password),
    special: /[^\p{L}\p{N}]/u.test(password),
  }
}

const usernamePattern = /^[A-Za-z][A-Za-z0-9_]{2,19}$/
const reservedUsernames = new Set(
  ('admin administrator root superuser superadmin support help moderator moder moderators '
    + 'api system null undefined none trajectory official staff security mail postmaster webmaster '
    + 'info team service robot bot guest user users test dev owner').split(' '),
)
const staffName = /admin|администратор|модератор|поддержка|support|moderator|official|staff/iu
const passwordLengthError = 'auth.error.password_length'
const weakPasswordError = 'auth.error.password_weak'

export function usernameError(value: string) {
  const username = value.trim().toLowerCase()
  if (!usernamePattern.test(value.trim())) return 'auth.error.username_invalid'
  if (reservedUsernames.has(username)) return 'auth.error.username_reserved'
  return undefined
}

export function todayInMoscow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type)?.value).join('-')
}

export function isValidBirthDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000') || value > todayInMoscow()) return false
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function ageFromBirthDate(value: string): number | null {
  if (!isValidBirthDate(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const [todayYear, todayMonth, todayDay] = todayInMoscow().split('-').map(Number)
  const birthdayPassed = todayMonth > month || (todayMonth === month && todayDay >= day)
  return todayYear - year - (birthdayPassed ? 0 : 1)
}

export function isEligibleBirthDate(value: string): boolean {
  const age = ageFromBirthDate(value)
  return age !== null && age >= AGE_MIN && age <= AGE_MAX
}

function emailError(value: string): string | undefined {
  const email = value.normalize('NFKC').trim().toLowerCase()
  const [local = '', domain = '', ...extra] = email.split('@')
  const invalid = 'auth.error.email_invalid'
  if (
    extra.length || !/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}$/.test(local)
    || local.startsWith('.') || local.endsWith('.') || local.includes('..')
    || !domain || /\s/u.test(domain) || Array.from(domain).some((character) => '/:?#%[]\\'.includes(character))
  ) return invalid

  try {
    const hostname = new URL('https://' + domain).hostname
    const labels = hostname.split('.')
    if (labels.length < 2 || local.length + hostname.length + 1 > 254
      || !labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
      return invalid
    }
    if (!['ru', 'xn--p1ai', 'su'].includes(labels.at(-1) ?? '')) {
      return 'auth.error.email_domain_not_allowed'
    }
  } catch {
    return invalid
  }
  return undefined
}

export function validateAccount(values: AccountValues, requireConsents: boolean): RegistrationErrors {
  const errors: RegistrationErrors = {}
  const email = emailError(values.email)
  if (email) errors.email = email
  const username = usernameError(values.username)
  if (username) errors.username = username

  const name = values.display_name.normalize('NFKC').trim()
  if (/[^\p{L} .'’-]/u.test(name) || !/\p{L}/u.test(name)
    || /[\p{Cc}\p{Cf}]/u.test(values.display_name)
    || Array.from(name).length > 40 || staffName.test(name) || /^(https?|www\.)/i.test(name)) {
    errors.display_name = 'auth.error.display_name_invalid'
  }

  const password = values.password.toLowerCase()
  const local = values.email.normalize('NFKC').trim().toLowerCase().split('@')[0] ?? ''
  const parts = [values.username.trim().toLowerCase(), local, local.split('+')[0] ?? '']
  const rules = passwordRuleState(values.password)
  if (!rules.length) {
    errors.password = passwordLengthError
  } else if (!rules.digit || !rules.upper || !rules.lower || !rules.special
    || parts.some((part) => part && (password === part || (part.length >= 3 && password.includes(part))))) {
    errors.password = weakPasswordError
  }

  if (values.password !== values.password_confirm) errors.password_confirm = 'auth.error.password_mismatch'
  if (requireConsents && !values.pd_consent) errors.pd_consent = 'auth.error.consent_required'
  if (requireConsents && !values.terms_accepted) errors.terms_accepted = 'auth.error.terms_required'
  return errors
}
