import '../index.css'
import { detectLocale, translate } from '../i18n/catalog'
import { initializeTheme } from '../theme/theme-storage'

initializeTheme()

const locale = detectLocale()
const title = translate(locale, 'app.offline.title')
document.documentElement.lang = locale
document.title = title
document.getElementById('offline-title')!.textContent = title
document.getElementById('offline-description')!.textContent = translate(locale, 'app.offline.description')

const retry = document.getElementById('offline-retry')!
retry.textContent = translate(locale, 'common.actions.retry')
retry.addEventListener('click', () => window.location.reload())
