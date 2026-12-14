import type { ReactNode } from 'react'
import { BrandLogo } from '../../components/ui'

interface ErrorPageProps {
  title: string
  description: string
  action?: ReactNode
  code?: number
}

export function ErrorPage({ title, description, action, code }: ErrorPageProps) {
  return (
    <main className="public-studio public-status">
      <div className="public-studio-frame">
        <div className="public-status-brand"><BrandLogo size="lg" /></div>
        <div className="public-studio-frost public-status-card">
          <div className="public-status-visual" aria-hidden="true">
            <svg focusable="false" viewBox="0 0 240 150" fill="none">
              <ellipse cx="125" cy="78" rx="99" ry="37" transform="rotate(-20 125 78)" stroke="currentColor" opacity=".35" />
              <ellipse cx="125" cy="78" rx="68" ry="57" transform="rotate(24 125 78)" stroke="currentColor" opacity=".26" />
              <path d="M19 123c35-25 74-37 105-38 31-1 62-19 88-57" stroke="currentColor" strokeWidth="2" strokeDasharray="2 5" strokeLinecap="round" />
              <circle cx="39" cy="112" r="5" fill="currentColor" />
              <circle cx="212" cy="28" r="5" fill="currentColor" />
              <circle cx="212" cy="28" r="10" stroke="currentColor" opacity=".5" />
            </svg>
            {code ? <span>{code}</span> : null}
          </div>
          <div className="public-status-copy">
            <h1 className="public-panel-title">{title}</h1>
            <p className="type-body text-ink-2">{description}</p>
            {action ? <div className="public-status-action">{action}</div> : null}
          </div>
        </div>
      </div>
    </main>
  )
}
