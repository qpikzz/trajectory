import ReactMarkdown from 'react-markdown'

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

function safeHref(href: string | undefined): string | null {
  if (!href) return null
  try {
    const url = new URL(href, window.location.origin)
    return SAFE_PROTOCOLS.has(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

export function ChatMarkdown({ content }: { content: string }) {
  return (
    <div className="chat-markdown type-body">
      <ReactMarkdown
        components={{
          a({ href, children }) {
            const safe = safeHref(href)
            if (!safe) return <span>{children}</span>
            const external = safe.startsWith('http')
            return (
              <a
                href={safe}
                {...(external
                  ? { target: '_blank', rel: 'noopener noreferrer nofollow' }
                  : {})}
              >
                {children}
              </a>
            )
          },
          img({ alt }) {
            return <span className="type-caption text-ink-muted">{alt ?? ''}</span>
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
