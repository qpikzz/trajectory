// Both navigation surfaces represent the same sections, including their detail pages.
export function sectionActive(section: string, pathname: string) {
  if (section === '/') return pathname === '/'
  if (section === '/schedule' && pathname === '/plan') return true
  if (section === '/storage' && (pathname === '/notes' || pathname.startsWith('/notes/'))) {
    return true
  }
  return pathname === section || pathname.startsWith(section + '/')
}
