import { describe, expect, it } from 'vitest'
import {
  GRAPE_COUNT,
  evaluateAcceptance,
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
  ])('maps %s to its exact slot', (time, index) => {
    const state = getRitualState(TARGET, new Set(), time)
    if (index === null) {
      expect(state.activeIndex).toBeNull()
    } else {
      expect(state.activeIndex).toBe(index)
    }
  })
})

describe('acceptance', () => {
  it('accepts exactly one tap in every window', () => {
    for (let index = 0; index < GRAPE_COUNT; index += 1) {
      const timestamp = START + index * 1_000 + 450
      expect(evaluateAcceptance(TARGET, new Set(), timestamp)).toEqual({
        accepted: true,
        reason: 'accepted',
        slotIndex: index,
      })
    }
  })

  it('rejects early, duplicate, future and post-midnight taps', () => {
    expect(evaluateAcceptance(TARGET, new Set(), START - 1).reason).toBe('too-early')
    expect(evaluateAcceptance(TARGET, new Set([2]), START + 2_100).reason).toBe(
      'already-eaten',
    )
    expect(evaluateAcceptance(TARGET, new Set(), TARGET).reason).toBe('ended')
  })

  it('does not allow a missed grape to be caught up later', () => {
    const accepted = new Set<number>()
    expect(evaluateAcceptance(TARGET, accepted, START + 100)).toMatchObject({
      accepted: true,
      slotIndex: 0,
    })
    accepted.add(0)
    expect(evaluateAcceptance(TARGET, accepted, START + 2_200)).toMatchObject({
      accepted: true,
      slotIndex: 2,
    })
    expect(getRitualState(TARGET, accepted, START + 2_200).slots[1].state).toBe('missed')
  })
})

describe('phases and completion', () => {
  it('stays waiting, arms for the final minute, then goes live', () => {
    expect(getRitualState(TARGET, new Set(), TARGET - 120_000).phase).toBe('waiting')
    expect(getRitualState(TARGET, new Set(), TARGET - 60_000).phase).toBe('armed')
    expect(getRitualState(TARGET, new Set(), TARGET - 12_000).phase).toBe('live')
  })

  it('holds all twelve before midnight and only completes at midnight', () => {
    const all = new Set(Array.from({ length: GRAPE_COUNT }, (_, index) => index))
    expect(getRitualState(TARGET, all, TARGET - 1).phase).toBe('holding')
    expect(getRitualState(TARGET, all, TARGET).phase).toBe('complete')
  })

  it('shows missed at midnight when even one slot is absent', () => {
    const eleven = new Set(Array.from({ length: 11 }, (_, index) => index))
    const state = getRitualState(TARGET, eleven, TARGET)
    expect(state.phase).toBe('missed')
    expect(state.eatenCount).toBe(11)
    expect(state.missedCount).toBe(1)
  })

  it('keeps a failed run live so remaining grapes can still be eaten', () => {
    const state = getRitualState(TARGET, new Set([0]), START + 2_100)
    expect(state.phase).toBe('live')
    expect(state.activeIndex).toBe(2)
    expect(state.canStillComplete).toBe(false)
    expect(state.missedCount).toBe(1)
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
