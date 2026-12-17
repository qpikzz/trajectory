import { useI18n } from '../../i18n/useI18n'
import type { OnboardingAnswers, OnboardingCatalogs } from '../../onboarding/types'

interface RouteProps {
  stage: number
  answers: OnboardingAnswers
  catalogs: OnboardingCatalogs | null
}

export function RouteMap({ stage, answers, catalogs }: RouteProps) {
  const { t } = useI18n()
  const who = catalogs?.who_types.find(item => item.id === answers.who_type)
  const topic = catalogs?.interest_areas.find(item =>
    item.id === (answers.primary_interest_area_id ?? answers.interest_area_ids[0]))
  const time = catalogs?.study_times.find(item => item.id === answers.study_time)
  const details = [
    answers.who_other || (who && t(who.name_key)),
    topic ? t(topic.name_key) : answers.custom_interest,
    time && t(time.label_key),
  ]
  return <aside className="public-studio-plate study-map" aria-label={t('onboarding.route.title')}>
    <p className="public-studio-headline">{t('onboarding.route.title')}</p>
    <svg className="map" viewBox="0 0 460 284" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="depth" cx=".28" cy=".25" r=".92"><stop stopColor="var(--space)"/><stop offset="1" stopColor="var(--sky)"/></radialGradient>
        <linearGradient id="limb" x1="0" x2="1" y1="0" y2="1"><stop stopColor="var(--orbit)"/><stop offset="1" stopColor="var(--accent)"/></linearGradient>
        <pattern id="globe" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".6" fill="var(--orbit)" opacity=".45"/></pattern>
      </defs>
      <g stroke="var(--orbit)" opacity=".48" strokeWidth=".8">
        <path d="M44 145L60 128L93 131L109 115 M342 55l20-22 31 16 24-19 M361 241l14-17 24 6 22-16" strokeDasharray="2 3"/>
        <ellipse cx="249" cy="151" rx="182" ry="62" transform="rotate(-27 249 151)"/>
        <ellipse cx="249" cy="151" rx="161" ry="78" transform="rotate(-27 249 151)" strokeDasharray="2 6" opacity=".8"/>
        <ellipse cx="249" cy="151" rx="202" ry="87" transform="rotate(-27 249 151)" opacity=".41"/>
        <path d="M249 38v224M119 151h279" strokeDasharray="1 5"/>
      </g>
      <g fill="var(--orbit)" opacity=".76"><circle cx="44" cy="145" r="2"/><circle cx="60" cy="128" r="2.6"/><circle cx="93" cy="131" r="1.8"/><circle cx="109" cy="115" r="2.3"/><circle cx="342" cy="55" r="1.8"/><circle cx="362" cy="33" r="2.5"/><circle cx="393" cy="49" r="2"/><circle cx="417" cy="30" r="2.5"/><circle cx="361" cy="241" r="2"/><circle cx="375" cy="224" r="1.8"/><circle cx="399" cy="230" r="2"/><circle cx="421" cy="214" r="2"/></g>
      <circle cx="249" cy="151" r="72" fill="url(#depth)" stroke="url(#limb)" strokeWidth="1.2"/><circle cx="249" cy="151" r="68" fill="url(#globe)" opacity=".55"/>
      <g opacity=".37" stroke="var(--orbit)" strokeWidth=".9"><ellipse cx="249" cy="151" rx="55" ry="71" transform="rotate(-25 249 151)"/><ellipse cx="249" cy="151" rx="31" ry="71" transform="rotate(-25 249 151)"/><ellipse cx="249" cy="151" rx="70" ry="37" transform="rotate(-25 249 151)"/><ellipse cx="249" cy="151" rx="70" ry="16" transform="rotate(-25 249 151)"/></g>
      <g className="orbit-spin" stroke="var(--accent)" strokeWidth="1.05" opacity=".74"><circle cx="250" cy="157" r="89" strokeDasharray="53 506"/><circle cx="250" cy="68" r="2.6" fill="var(--accent)"/></g>
      <path d="M163 214C232 227 332 171 372 121" stroke="var(--orbit)" opacity=".54" strokeWidth="1.1"/>
      <path className="track" d="M45 246C84 246 100 236 126 222C177 195 187 179 231 167C274 155 284 182 328 167C364 155 382 132 396 100L421 53"/>
      <path className="trail" strokeDashoffset={[80, 53, 12, 0][stage]} pathLength="100" d="M45 246C84 246 100 236 126 222C177 195 187 179 231 167C274 155 284 182 328 167C364 155 382 132 396 100L421 53"/>
      <path d="M417 71l4-18-15 10" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      {['126 222', '231 167', '396 100'].map((point, index) =>
        <g key={point} transform={`translate(${point})`} fill={index <= stage ? 'var(--accent)' : 'var(--sky)'}>
          {index === stage && <circle r="23" opacity=".22" />}
          <circle r="15" stroke="var(--accent)" strokeWidth="1.5" />
          <text y="5" textAnchor="middle" fontWeight="700" fill={index <= stage ? 'var(--sky)' : 'var(--accent)'}>{index+1}</text>
        </g>)}
    </svg>
    <ol>
      {['start', 'direction', 'pace'].map((name, index) =>
        <li key={name} aria-current={index === stage ? 'step' : undefined} data-done={index < stage}>
          <span aria-hidden="true">{index < stage ? '✓' : index + 1}</span>
          <strong>{t('onboarding.route.' + name)}</strong>
          <small>{details[index]}</small>
        </li>)}
    </ol>
  </aside>
}
