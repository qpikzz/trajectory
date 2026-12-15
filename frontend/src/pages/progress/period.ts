import { monday, monthStart, shiftDay, shiftMonth } from '../schedule/dates'
import type { PlanActualDay } from '../app/home-api'

export type Period = 'day' | 'week' | 'month'

export function startOf(day: string, period: Period) {
  return period === 'week' ? monday(day) : period === 'month' ? monthStart(day) : day
}

export function move(start: string, period: Period, by: number) {
  return period === 'month' ? shiftMonth(start, by) : shiftDay(start, by * (period === 'week' ? 7 : 1))
}

export function totals(days: PlanActualDay[]) {
  return days.reduce((sum, day) => ({
    planned: sum.planned + day.planned_minutes,
    minutes: sum.minutes + (day.reported_actual_minutes ?? 0),
    recorded: sum.recorded || day.reported_actual_minutes !== null,
    done: sum.done + day.completed_tasks,
    verified: sum.verified + day.confirmed_tasks,
  }), { planned: 0, minutes: 0, recorded: false, done: 0, verified: 0 })
}
