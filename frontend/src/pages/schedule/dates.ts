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
