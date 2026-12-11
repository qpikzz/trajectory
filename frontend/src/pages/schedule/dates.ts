export function shiftDay(day: string, count: number) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

export function monday(day: string) {
  return shiftDay(day, -(new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7)
}

export function todayInBrowser() {
  const date = new Date()
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function monthStart(day: string) {
  return day.slice(0, 7) + '-01'
}

export function monthEnd(day: string) {
  const date = new Date(monthStart(day) + 'T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.toISOString().slice(0, 10)
}

export function shiftMonth(day: string, count: number) {
  const date = new Date(monthStart(day) + 'T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + count, 1)
  return date.toISOString().slice(0, 10)
}

export function rangeDays(from: string, to: string) {
  const days: string[] = []
  let cursor = from
  while (cursor <= to && days.length < 366) {
    days.push(cursor)
    cursor = shiftDay(cursor, 1)
  }
  return days
}
