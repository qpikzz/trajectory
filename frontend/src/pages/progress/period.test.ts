import { describe, expect, it } from 'vitest'
import { move, startOf, totals } from './period'

describe('study periods', () => {
  it('uses calendar boundaries even across leap days and years', () => {
    expect(startOf('2025-01-01', 'week')).toBe('2024-12-30')
    expect(move('2024-03-01', 'month', -1)).toBe('2024-02-01')
    expect(move('2024-03-01', 'day', -1)).toBe('2024-02-29')
  })
  it('distinguishes unreported time from zero and preserves overtime', () => {
    const row = { date: '2026-01-03', planned_minutes: 20, reported_actual_minutes: null, completed_tasks: 1, confirmed_tasks: 0 }
    expect(totals([row]).recorded).toBe(false)
    expect(totals([{ ...row, reported_actual_minutes: 0 }]).recorded).toBe(true)
    expect(totals([row, { ...row, reported_actual_minutes: 70, confirmed_tasks: 1 }])).toEqual({
      recorded: true, planned: 40, minutes: 70, done: 2, verified: 1,
    })
  })
})
