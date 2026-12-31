import { describe, expect, it } from 'vitest'
import {
  GRAPE_COUNT,
  formatCountdown,
  getNextNewYearMidnight,
  getRitualState,
  getSlotWindow,
} from '../src/ritual'

// 2026-12-31 23:59:48 in Asia/Shanghai.
const TARGET = new Date(2027, 0, 1, 0, 0, 0, 0).getTime()
const START = TARGET - 12_000

describe('new year target', () => {
  it('finds the upcoming local new year from any point in the year', () => {
    expect(getNextNewYearMidnight(new Date(2026, 11, 31, 23, 59, 47, 999).getTime())).toBe(
      new Date(2027, 0, 1).getTime(),
    )
    expect(getNextNewYearMidnight(new Date(2027, 0, 1, 0, 0, 0).getTime())).toBe(
      new Date(2028, 0, 1).getTime(),
    )
    expect(getNextNewYearMidnight(new Date(2027, 6, 12, 12).getTime())).toBe(
      new Date(2028, 0, 1).getTime(),
    )
  })
})

describe('the twelve one-second windows', () => {
  it('runs from 23:59:48 through the end of 23:59:59', () => {
    expect(getSlotWindow(TARGET, 0)).toEqual({
      startsAt: START,
      endsAt: START + 1_000,
    })
    expect(getSlotWindow(TARGET, 11)).toEqual({
      startsAt: TARGET - 1_000,
      endsAt: TARGET,
    })
  })

  it.each([
    [START - 1, null],
    [START, 0],
    [START + 999.999, 0],
    [START + 1_000, 1],
    [TARGET - 1, 11],
    [TARGET, null],
  ])('maps %s to its exact second', (time, index) => {
    expect(getRitualState(TARGET, time).activeIndex).toBe(index)
  })
})

describe('automatic progression', () => {
  it('stays waiting, arms for the final minute, then goes live on its own', () => {
    expect(getRitualState(TARGET, TARGET - 120_000).phase).toBe('waiting')
    expect(getRitualState(TARGET, TARGET - 60_000).phase).toBe('armed')
    expect(getRitualState(TARGET, TARGET - 12_000).phase).toBe('live')
  })

  it('completes each grape when its second ends without any input', () => {
    const first = getRitualState(TARGET, START + 100)
    expect(first.slots[0].state).toBe('active')
    expect(first.completedCount).toBe(0)

    const second = getRitualState(TARGET, START + 1_100)
    expect(second.slots[0].state).toBe('complete')
    expect(second.slots[1].state).toBe('active')
    expect(second.completedCount).toBe(1)
  })

  it('opens directly on the correct second when the page is opened late', () => {
    const state = getRitualState(TARGET, START + 7_250)
    expect(state.activeIndex).toBe(7)
    expect(state.slots.slice(0, 7).every((slot) => slot.state === 'complete')).toBe(true)
    expect(state.slots[7].state).toBe('active')
    expect(state.completedCount).toBe(7)
  })

  it('finishes the full sequence at midnight with no missed outcome', () => {
    const before = getRitualState(TARGET, TARGET - 1)
    expect(before.phase).toBe('live')
    expect(before.slots[11].state).toBe('active')

    const midnight = getRitualState(TARGET, TARGET)
    expect(midnight.phase).toBe('complete')
    expect(midnight.completedCount).toBe(GRAPE_COUNT)
    expect(midnight.slots.every((slot) => slot.state === 'complete')).toBe(true)
  })
})

describe('countdown formatting', () => {
  it('formats days and wraps seconds safely', () => {
    expect(formatCountdown(86_400_000 + 3_661_000)).toEqual({
      days: 1,
      time: '01:01:01',
    })
    expect(formatCountdown(-100)).toEqual({ days: 0, time: '00:00:00' })
  })
})
