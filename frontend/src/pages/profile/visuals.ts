const themeClasses: Record<string, string> = {
  theme_default: 'profile-theme--default',
  theme_mint: 'profile-theme--mint',
  theme_ocean: 'profile-theme--ocean',
  theme_forest: 'profile-theme--forest',
  theme_sunset: 'profile-theme--sunset',
  theme_aurora: 'profile-theme--aurora',
  theme_galaxy: 'profile-theme--galaxy',
}

const backgroundClasses: Record<string, string> = {
  background_default: 'profile-background--default',
  background_stars: 'profile-background--stars',
  background_galaxy: 'profile-background--galaxy',
}

const frameClasses: Record<string, string> = {
  frame_default: 'profile-frame--default',
  frame_plus: 'profile-frame--plus',
  frame_pro: 'profile-frame--pro',
}

export const defaultThemeId = 'theme_default'
export const defaultThemeNameKey = 'profile.theme.default'
export const showcaseLimit = 6

export function themeClassName(themeId: string): string {
  return themeClasses[themeId] ?? themeClasses[defaultThemeId]
}

export function backgroundClassName(backgroundId: string | null): string {
  return backgroundId ? backgroundClasses[backgroundId] ?? '' : ''
}

export function frameClassName(frameId: string | null): string {
  return frameId ? frameClasses[frameId] ?? '' : ''
}

export function avatarAltKey(avatarId: string): string {
  const index = avatarId.split('_')[1]
  return index ? `profile.avatar.${index}.alt` : 'profile.avatar.title'
}

export function achievementTitle(t: (key: string) => string, titleKey: string): string {
  const title = t(titleKey)
  return title === titleKey ? t('profile.achievements.generic') : title
}

export interface InterestFields {
  slug: string
  name_key: string | null
  custom_text: string | null
}

export function interestLabel(item: InterestFields, t: (key: string) => string): string {
  const custom = item.custom_text?.trim()
  if (item.name_key) {
    const translated = t(item.name_key)
    if (translated !== item.name_key) return translated
  }
  if (custom) return custom
  return t('catalog.interest.' + item.slug)
}
