export const GRAPE_COUNT = 12
export const SLOT_MS = 1_000
export const RUN_MS = GRAPE_COUNT * SLOT_MS
export const ARM_LEAD_MS = 60_000
export const PRACTICE_LEAD_MS = 3_000

export type RitualPhase =
  | 'waiting'
  | 'armed'
  | 'live'
  | 'holding'
  | 'complete'
  | 'missed'

export type SlotState = 'upcoming' | 'active' | 'eaten' | 'missed'

export interface Slot {
  index: number
  number: number
  state: SlotState
  startsAt: number
  endsAt: number
}

export interface RitualState {
  phase: RitualPhase
  activeIndex: number | null
  eatenCount: number
  missedCount: number
  remainingCount: number
  canStillComplete: boolean
  msToStart: number
  msToMidnight: number
  slotProgress: number
  slots: Slot[]
}

export type AcceptanceReason =
  | 'accepted'
  | 'too-early'
  | 'not-current'
  | 'already-eaten'
  | 'ended'

export interface Acceptance {
  accepted: boolean
  reason: AcceptanceReason
  slotIndex: number | null
}

export type AcceptedSlots = ReadonlySet<number>

/**
 * The next Gregorian new year at 00:00 in the device's local time zone.
 * Constructing the date from local parts keeps the result correct across DST.
 */
export function getNextNewYearMidnight(nowMs: number): number {
  const localYear = new Date(nowMs).getFullYear()
  return new Date(localYear + 1, 0, 1, 0, 0, 0, 0).getTime()
}

export function getRitualStart(targetMs: number): number {
  return targetMs - RUN_MS
}

export function getSlotWindow(targetMs: number, index: number): {
  startsAt: number
  endsAt: number
} {
  if (!Number.isInteger(index) || index < 0 || index >= GRAPE_COUNT) {
    throw new RangeError(`Grape index must be an integer from 0 to ${GRAPE_COUNT - 1}`)
  }

  const startsAt = getRitualStart(targetMs) + index * SLOT_MS
  return { startsAt, endsAt: startsAt + SLOT_MS }
}

export function getSlotIndexAt(targetMs: number, nowMs: number): number | null {
  const elapsed = nowMs - getRitualStart(targetMs)
  if (elapsed < 0 || elapsed >= RUN_MS) return null
  return Math.floor(elapsed / SLOT_MS)
}

/**
 * Accepts a timestamp only once for the one-second grape it belongs to.
 * Earlier missed grapes never unlock a catch-up tap.
 */
export function evaluateAcceptance(
  targetMs: number,
  accepted: AcceptedSlots,
  nowMs: number,
): Acceptance {
  if (nowMs >= targetMs) {
    return { accepted: false, reason: 'ended', slotIndex: null }
  }

  const slotIndex = getSlotIndexAt(targetMs, nowMs)
  if (slotIndex === null) {
    return { accepted: false, reason: 'too-early', slotIndex: null }
  }

  if (accepted.has(slotIndex)) {
    return { accepted: false, reason: 'already-eaten', slotIndex }
  }

  return { accepted: true, reason: 'accepted', slotIndex }
}

export function getRitualState(
  targetMs: number,
  accepted: AcceptedSlots,
  nowMs: number,
): RitualState {
  const validAccepted = new Set(
    [...accepted].filter((index) => Number.isInteger(index) && index >= 0 && index < GRAPE_COUNT),
  )
  const ritualStart = getRitualStart(targetMs)
  const activeIndex = getSlotIndexAt(targetMs, nowMs)
  const ended = nowMs >= targetMs

  const slots: Slot[] = Array.from({ length: GRAPE_COUNT }, (_, index) => {
    const window = getSlotWindow(targetMs, index)
    let state: SlotState

    if (validAccepted.has(index)) {
      state = 'eaten'
    } else if (nowMs >= window.endsAt) {
      state = 'missed'
    } else if (nowMs >= window.startsAt) {
      state = 'active'
    } else {
      state = 'upcoming'
    }

    return {
      index,
      number: index + 1,
      state,
      ...window,
    }
  })

  const eatenCount = validAccepted.size
  const missedCount = slots.filter((slot) => slot.state === 'missed').length

  let phase: RitualPhase
  if (ended) {
    phase = eatenCount === GRAPE_COUNT ? 'complete' : 'missed'
  } else if (eatenCount === GRAPE_COUNT) {
    phase = 'holding'
  } else if (nowMs >= ritualStart) {
    phase = 'live'
  } else if (nowMs >= ritualStart - ARM_LEAD_MS) {
    phase = 'armed'
  } else {
    phase = 'waiting'
  }

  let slotProgress = 0
  if (activeIndex !== null) {
    const activeWindow = getSlotWindow(targetMs, activeIndex)
    slotProgress = Math.min(
      1,
      Math.max(0, (nowMs - activeWindow.startsAt) / SLOT_MS),
    )
  }

  return {
    phase,
    activeIndex,
    eatenCount,
    missedCount,
    remainingCount: GRAPE_COUNT - eatenCount,
    canStillComplete: missedCount === 0 && eatenCount <= GRAPE_COUNT,
    msToStart: Math.max(0, ritualStart - nowMs),
    msToMidnight: Math.max(0, targetMs - nowMs),
    slotProgress,
    slots,
  }
}

export function formatCountdown(ms: number): {
  days: number
  time: string
} {
  const totalSeconds = Math.max(0, Math.floor(ms / 1_000))
  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60

  return {
    days,
    time: [hours, minutes, seconds]
      .map((part) => String(part).padStart(2, '0'))
      .join(':'),
  }
}
