import '@fontsource/cormorant-garamond/latin-400.css'
import '@fontsource/cormorant-garamond/latin-400-italic.css'
import '@fontsource/cormorant-garamond/latin-500.css'
import '@fontsource/cormorant-garamond/latin-600.css'
import '@fontsource/dm-mono/latin-400.css'
import '@fontsource/dm-mono/latin-500.css'
import './style.css'

import { SoundEngine } from './audio'
import { Celebration } from './celebration'
import {
  GRAPE_COUNT,
  PRACTICE_LEAD_MS,
  RUN_MS,
  evaluateAcceptance,
  formatCountdown,
  getNextNewYearMidnight,
  getRitualStart,
  getRitualState,
  type AcceptanceReason,
  type RitualPhase,
  type RitualState,
} from './ritual'
import { ScreenWakeLock } from './wake-lock'

const ATTEMPT_KEY = 'doce.attempt.v1'
const SOUND_KEY = 'doce.sound.v1'

interface Attempt {
  targetMs: number
  accepted: Set<number>
}

type Mode = 'real' | 'practice'

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Missing #${id}`)
  return element as T
}

function readStoredAttempt(): Attempt | null {
  try {
    const raw = localStorage.getItem(ATTEMPT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { targetMs?: unknown; accepted?: unknown }
    if (typeof parsed.targetMs !== 'number' || !Array.isArray(parsed.accepted)) return null
    const accepted = new Set(
      parsed.accepted.filter(
        (value): value is number =>
          Number.isInteger(value) && value >= 0 && value < GRAPE_COUNT,
      ),
    )
    return { targetMs: parsed.targetMs, accepted }
  } catch {
    return null
  }
}

function storeAttempt(attempt: Attempt): void {
  try {
    localStorage.setItem(
      ATTEMPT_KEY,
      JSON.stringify({
        targetMs: attempt.targetMs,
        accepted: [...attempt.accepted].sort((a, b) => a - b),
      }),
    )
  } catch {
    // Private-mode storage failures do not interrupt the ritual.
  }
}

function readSoundPreference(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === 'on'
  } catch {
    return false
  }
}

function storeSoundPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off')
  } catch {
    // Sound still toggles for this page even when storage is unavailable.
  }
}

const bootNow = Date.now()
const upcomingTarget = getNextNewYearMidnight(bootNow)
const currentLocalYearStart = new Date(new Date(bootNow).getFullYear(), 0, 1).getTime()
const storedAtBoot = readStoredAttempt()
const viewingRecentFinal =
  storedAtBoot?.targetMs === currentLocalYearStart &&
  bootNow >= currentLocalYearStart &&
  bootNow - currentLocalYearStart < 18 * 60 * 60 * 1_000 &&
  storedAtBoot.accepted.size > 0

let realTargetMs = viewingRecentFinal ? currentLocalYearStart : upcomingTarget
let realAttempt: Attempt = {
  targetMs: realTargetMs,
  accepted:
    storedAtBoot?.targetMs === realTargetMs ? new Set(storedAtBoot.accepted) : new Set(),
}
let practiceAttempt: Attempt | null = null
let mode: Mode = 'real'
let soundEnabled = readSoundPreference()

const audio = new SoundEngine()
void audio.setEnabled(soundEnabled)
const wakeLock = new ScreenWakeLock()
const celebration = new Celebration(byId<HTMLCanvasElement>('celebration-canvas'))

const els = {
  body: document.body,
  themeColor: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'),
  brandYear: byId('brand-year'),
  practiceFlag: byId('practice-flag'),
  practiceButton: byId<HTMLButtonElement>('practice-button'),
  practiceButtonLabel: byId('practice-button-label'),
  soundButton: byId<HTMLButtonElement>('sound-button'),
  soundLabel: byId('sound-label'),
  stage: byId('stage'),
  dial: byId('dial'),
  dialProgress: byId('dial-progress'),
  grapeRing: byId('grape-ring'),
  primary: byId<HTMLButtonElement>('primary-action'),
  eyebrow: byId('primary-eyebrow'),
  value: byId('primary-value'),
  note: byId('primary-note'),
  feedback: byId('stage-feedback'),
  sessionKicker: byId('session-kicker'),
  sessionTime: byId('session-time'),
  sessionDate: byId('session-date'),
  timeline: byId<HTMLOListElement>('timeline'),
  instruction: byId('instruction-text'),
  replayButton: byId<HTMLButtonElement>('replay-button'),
  replayLabel: byId('replay-label'),
  nextButton: byId<HTMLButtonElement>('next-button'),
  toast: byId('toast'),
  announcer: byId('announcer'),
} as const

const grapeButtons: HTMLButtonElement[] = []
const timelineItems: HTMLLIElement[] = []

for (let index = 0; index < GRAPE_COUNT; index += 1) {
  // Zero degrees points straight up, so grape 01 crowns the dial and the
  // remaining grapes proceed clockwise.
  const angle = index * 30
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'grape'
  button.dataset.index = String(index)
  button.style.setProperty('--angle', `${angle}deg`)
  button.style.setProperty('--counter-angle', `${-angle}deg`)
  button.style.setProperty('--order', String(index))
  button.setAttribute('aria-label', `第 ${index + 1} 颗葡萄，尚未轮到`)
  button.tabIndex = -1
  button.innerHTML = `
    <span class="grape__number">${String(index + 1).padStart(2, '0')}</span>
    <span class="grape__fruit" aria-hidden="true">
      <span class="grape__depth"></span>
      <span class="grape__shine"></span>
      <span class="grape__leaf"></span>
      <span class="grape__cut"></span>
    </span>
    <span class="grape__caption">等待</span>
  `
  els.grapeRing.append(button)
  grapeButtons.push(button)

  const item = document.createElement('li')
  item.style.setProperty('--order', String(index))
  item.innerHTML = `<span>${String(index + 1).padStart(2, '0')}</span><i></i>`
  els.timeline.append(item)
  timelineItems.push(item)
}

function updateOrbit(): void {
  const width = els.dial.getBoundingClientRect().width
  els.dial.style.setProperty('--orbit', `${Math.round(width * 0.405)}px`)
}

new ResizeObserver(updateOrbit).observe(els.dial)
updateOrbit()

function activeSession(): { targetMs: number; attempt: Attempt } {
  if (mode === 'practice' && practiceAttempt) {
    return { targetMs: practiceAttempt.targetMs, attempt: practiceAttempt }
  }
  return { targetMs: realTargetMs, attempt: realAttempt }
}

function currentState(now = Date.now()): RitualState {
  const session = activeSession()
  return getRitualState(session.targetMs, session.attempt.accepted, now)
}

const formatters = {
  clock: new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }),
  night: new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }),
  zone:
    new Intl.DateTimeFormat('zh-CN', {
      timeZoneName: 'shortOffset',
    })
      .formatToParts(new Date())
      .find((part) => part.type === 'timeZoneName')?.value ?? '本地时间',
}

function clockText(timestamp: number): string {
  return formatters.clock.format(new Date(timestamp)).replace(/^24:/, '00:')
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function shortCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1_000))
  if (totalSeconds >= 60) {
    return `${pad2(Math.floor(totalSeconds / 60))}:${pad2(totalSeconds % 60)}`
  }
  return `00:${pad2(totalSeconds)}`
}

let feedbackTimeout = 0
let toastTimeout = 0
let lastPointerAttempt = -10_000

function showFeedback(message: string, tone: 'soft' | 'warn' | 'good' = 'soft'): void {
  window.clearTimeout(feedbackTimeout)
  els.feedback.textContent = message
  els.feedback.dataset.tone = tone
  els.feedback.classList.remove('is-visible')
  void els.feedback.offsetWidth
  els.feedback.classList.add('is-visible')
  els.stage.classList.remove('is-shaking')
  if (tone !== 'good') {
    void els.stage.offsetWidth
    els.stage.classList.add('is-shaking')
  }
  feedbackTimeout = window.setTimeout(() => {
    els.feedback.classList.remove('is-visible')
    els.stage.classList.remove('is-shaking')
  }, 1_550)
}

function showToast(message: string): void {
  window.clearTimeout(toastTimeout)
  els.toast.textContent = message
  els.toast.classList.add('is-visible')
  toastTimeout = window.setTimeout(() => els.toast.classList.remove('is-visible'), 3_400)
}

function pulseBite(): void {
  els.stage.classList.remove('is-biting')
  void els.stage.offsetWidth
  els.stage.classList.add('is-biting')
  window.setTimeout(() => els.stage.classList.remove('is-biting'), 420)
}

function mergeStoredAttempt(targetMs: number, attempt: Attempt): void {
  const stored = readStoredAttempt()
  if (stored?.targetMs !== targetMs) return
  stored.accepted.forEach((index) => attempt.accepted.add(index))
}

function rejectionCopy(reason: AcceptanceReason, now: number): string {
  if (reason === 'already-eaten') return '这一秒已经吃过了'
  if (reason === 'ended') return '零点已经过了'
  const state = currentState(now)
  if (state.phase === 'armed') return '再等一下，第一颗还没亮'
  const target = activeSession().targetMs
  const distance = getRitualStart(target) - now
  if (distance > 60_000) return '还没到 23:59:48'
  return '先等这一颗亮起来'
}

function attemptEat(): void {
  const now = Date.now()
  const { targetMs, attempt } = activeSession()
  if (mode === 'real') mergeStoredAttempt(targetMs, attempt)

  const result = evaluateAcceptance(targetMs, attempt.accepted, now)
  if (!result.accepted || result.slotIndex === null) {
    showFeedback(rejectionCopy(result.reason, now), 'warn')
    audio.reject()
    if (navigator.vibrate) navigator.vibrate(8)
    refresh()
    return
  }

  attempt.accepted.add(result.slotIndex)
  if (mode === 'real') storeAttempt(attempt)
  audio.chomp(result.slotIndex)
  if (navigator.vibrate) navigator.vibrate(12)
  pulseBite()
  refresh()
}

els.primary.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  lastPointerAttempt = performance.now()
  attemptEat()
})

els.grapeRing.addEventListener('pointerdown', (event) => {
  const target = (event.target as Element).closest<HTMLButtonElement>('.grape')
  if (!target || event.button !== 0) return
  lastPointerAttempt = performance.now()
  attemptEat()
})

function handleSyntheticClick(): void {
  if (performance.now() - lastPointerAttempt < 800) return
  attemptEat()
}

els.primary.addEventListener('click', (event) => {
  if (event.detail === 0) handleSyntheticClick()
})
els.grapeRing.addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLButtonElement>('.grape')
  if (!target || event.detail !== 0) return
  handleSyntheticClick()
})

document.addEventListener('keydown', (event) => {
  if (event.repeat || (event.code !== 'Space' && event.code !== 'Enter')) return
  const target = event.target
  if (target instanceof Element && target.closest('button, a, input, textarea, select')) return
  event.preventDefault()
  attemptEat()
})

function practiceIsSafe(now = Date.now()): boolean {
  if (mode === 'practice') return true
  const state = currentState(now)
  return (
    (state.phase === 'waiting' || state.phase === 'armed') &&
    state.msToStart > PRACTICE_LEAD_MS + RUN_MS + 1_000
  )
}

function startPractice(): void {
  if (mode === 'real' && !practiceIsSafe()) {
    showFeedback('零点就在眼前，正式仪式不练习', 'warn')
    return
  }
  mode = 'practice'
  const targetMs = Date.now() + PRACTICE_LEAD_MS + RUN_MS
  practiceAttempt = { targetMs, accepted: new Set() }
  celebration.stop()
  showToast('练习场不计入今晚。先留三秒，第一颗随后亮起。')
  refresh()
}

function exitPractice(preempted = false): void {
  if (mode !== 'practice') return
  mode = 'real'
  practiceAttempt = null
  if (preempted) showToast('零点开始，正式仪式开始。')
  refresh()
}

function togglePractice(): void {
  if (mode === 'practice') {
    exitPractice()
  } else {
    startPractice()
  }
}

els.practiceButton.addEventListener('click', togglePractice)
els.replayButton.addEventListener('click', togglePractice)

els.nextButton.addEventListener('click', () => {
  const now = Date.now()
  realTargetMs = getNextNewYearMidnight(now)
  realAttempt = { targetMs: realTargetMs, accepted: new Set() }
  mode = 'real'
  practiceAttempt = null
  celebration.stop()
  refresh()
})

function updateSoundButton(): void {
  els.soundButton.setAttribute('aria-pressed', String(soundEnabled))
  els.soundLabel.textContent = `声音 ${soundEnabled ? '开' : '关'}`
  els.soundButton.classList.toggle('is-on', soundEnabled)
}

els.soundButton.addEventListener('click', async () => {
  soundEnabled = !soundEnabled
  storeSoundPreference(soundEnabled)
  updateSoundButton()
  await audio.setEnabled(soundEnabled)
  if (soundEnabled) audio.tick(0)
})

updateSoundButton()

document.addEventListener(
  'pointerdown',
  () => {
    void audio.unlock()
  },
  { capture: true },
)

window.addEventListener('storage', (event) => {
  if (event.key === ATTEMPT_KEY && mode === 'real') {
    const stored = readStoredAttempt()
    if (stored?.targetMs === realTargetMs) {
      realAttempt = {
        targetMs: realTargetMs,
        accepted: new Set(stored.accepted),
      }
      refresh()
    }
  }
})

let announcedKey = ''
let previousPhase: RitualPhase | null = null
let previousMode: Mode | null = null
let previousActiveIndex: number | null = null
let previousTarget: number | null = null
let previousSlotSignature = ''
let previousCenterKey = ''
let previousControlsKey = ''
let previousAtmosphere = ''
let rafId = 0
let timerId = 0

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text
}

function renderGrapes(state: RitualState): void {
  const signature = state.slots.map((slot) => slot.state[0]).join('')
  if (signature === previousSlotSignature) return
  previousSlotSignature = signature

  state.slots.forEach((slot, index) => {
    const button = grapeButtons[index]
    const timelineItem = timelineItems[index]
    for (const element of [button, timelineItem]) {
      element.classList.toggle('is-active', slot.state === 'active')
      element.classList.toggle('is-eaten', slot.state === 'eaten')
      element.classList.toggle('is-missed', slot.state === 'missed')
    }
    const current = state.phase === 'live' && slot.state === 'active'
    button.tabIndex = current ? 0 : -1
    button.setAttribute('aria-disabled', String(!current))
    const caption =
      slot.state === 'active'
        ? '现在'
        : slot.state === 'eaten'
          ? '已吃'
          : slot.state === 'missed'
            ? '错过'
            : '等待'
    const captionElement = button.querySelector<HTMLElement>('.grape__caption')
    if (captionElement) captionElement.textContent = caption
    button.setAttribute(
      'aria-label',
      `第 ${slot.number} 颗葡萄，${caption}${current ? '。现在按下吃掉' : ''}`,
    )
    timelineItem.setAttribute(
      'aria-label',
      `第 ${slot.number} 颗，${caption}`,
    )
  })
}

function centerContent(
  state: RitualState,
  targetMs: number,
): { eyebrow: string; value: string; note: string; actionable: boolean } {
  const currentSlot =
    state.activeIndex === null ? null : state.slots[state.activeIndex]
  const currentEaten = currentSlot?.state === 'eaten'

  if (state.phase === 'waiting') {
    const countdown = formatCountdown(state.msToStart)
    return {
      eyebrow: countdown.days > 0 ? `${countdown.days} 天 · 距离第一颗` : '距离第一颗',
      value: countdown.time,
      note: `今晚 ${clockText(getRitualStart(targetMs))} 开始`,
      actionable: false,
    }
  }

  if (state.phase === 'armed') {
    return {
      eyebrow: mode === 'practice' ? '准备练习' : '把手放近一点',
      value: shortCountdown(state.msToStart),
      note: `${clockText(getRitualStart(targetMs))} 第一颗亮起`,
      actionable: false,
    }
  }

  if (state.phase === 'live') {
    const number = currentSlot ? pad2(currentSlot.number) : '00'
    return {
      eyebrow: currentEaten ? `第 ${number} 颗 · 吃到了` : `第 ${number} 颗 · 就是现在`,
      value: currentEaten ? '✓' : '吃',
      note: currentEaten
        ? '下一颗会在下一秒亮起'
        : state.missedCount > 0
          ? '继续跟上，今年已无法凑齐'
          : mode === 'practice'
            ? '和今晚完全相同的节奏'
            : '别等，下一颗不会等你',
      actionable: !currentEaten,
    }
  }

  if (state.phase === 'holding') {
    return {
      eyebrow: mode === 'practice' ? '练习 · 十二颗完成' : '十二颗 · 全部吃掉',
      value: '12/12',
      note:
        mode === 'practice'
          ? '等到计时归零，就完成了'
          : `保持这一口气，等 ${clockText(targetMs)}`,
      actionable: false,
    }
  }

  if (state.phase === 'complete') {
    const year = new Date(targetMs).getFullYear()
    return {
      eyebrow: mode === 'practice' ? '练习完成' : 'Feliz año nuevo',
      value: '12/12',
      note:
        mode === 'practice'
          ? '节奏很好，正式开始时再来一次'
          : `${year} · 十二颗都在零点之前`,
      actionable: false,
    }
  }

  return {
    eyebrow: mode === 'practice' ? '练习结束' : '零点到了',
    value: `${state.eatenCount}/12`,
    note:
      mode === 'practice'
        ? `吃到了 ${state.eatenCount} 颗，再跟着整秒试一次`
        : state.eatenCount === 0
          ? '没关系，明年再来；现在可以先练习'
          : `吃到了 ${state.eatenCount} 颗，错过的 ${state.missedCount} 秒不补`,
    actionable: false,
  }
}

function renderCenter(state: RitualState): void {
  const targetMs = activeSession().targetMs
  const content = centerContent(state, targetMs)
  const key = `${content.eyebrow}|${content.value}|${content.note}|${content.actionable}`
  if (key !== previousCenterKey) {
    previousCenterKey = key
    setText(els.eyebrow, content.eyebrow)
    setText(els.value, content.value)
    setText(els.note, content.note)
    els.value.classList.toggle('is-countdown', state.phase === 'waiting')
    els.value.classList.toggle('is-action', content.actionable)
    els.value.classList.toggle('is-score', state.phase !== 'waiting' && state.phase !== 'armed')
    els.primary.classList.toggle('is-actionable', content.actionable)
    els.primary.setAttribute(
      'aria-label',
      content.actionable
        ? `${content.eyebrow}，按下吃掉这一颗`
        : `${content.eyebrow}，${content.value}，${content.note}`,
    )
  }
}

function instructionCopy(state: RitualState): string {
  if (mode === 'practice' && state.phase === 'armed') {
    return '先留三秒准备。第一颗亮起后，每一秒只吃一颗。'
  }
  if (state.phase === 'waiting') {
    return '每颗葡萄只停留一秒。整点之前，刚刚好吃完十二颗。'
  }
  if (state.phase === 'armed') {
    return '不要提前点。最上面第一颗会在 23:59:48 亮起。'
  }
  if (state.phase === 'live') {
    if (state.activeIndex !== null && state.slots[state.activeIndex].state === 'eaten') {
      return '吃到了。松一口气，下一颗会在整秒边界亮起。'
    }
    if (state.missedCount > 0) {
      return '慢了一拍。仍可继续把剩下的吃完，但这一轮已不能凑齐十二颗。'
    }
    return `第 ${pad2((state.activeIndex ?? 0) + 1)} 颗正在亮。现在吃掉，一秒后换下一颗。`
  }
  if (state.phase === 'holding') {
    return mode === 'practice'
      ? '十二颗已经按秒吃完。保持等待，直到练习计时归零。'
      : '十二颗已经全部吃到了。现在什么都不用做，等零点。'
  }
  if (state.phase === 'complete') {
    return mode === 'practice'
      ? '练习完成。正式开始时，第一颗仍会在 23:59:48 亮起。'
      : '零点到了。十二颗都在 00:00:00 之前吃完，新年快乐。'
  }
  return mode === 'practice'
    ? `这次吃到了 ${state.eatenCount} 颗。用同样的十二秒再试一遍。`
    : `零点到了。这一轮吃到了 ${state.eatenCount} 颗；错过的秒位不会追补。`
}

function updateControls(state: RitualState): void {
  const final = state.phase === 'complete' || state.phase === 'missed'
  let topLabel = '练习 12 秒'
  let topDisabled = false
  let replayLabel = '先练习一次'
  let replayDisabled = false

  if (mode === 'practice') {
    topLabel = '退出练习'
    replayLabel = '退出练习'
  } else if (state.phase === 'live' || state.phase === 'holding') {
    topLabel = '正式仪式中'
    topDisabled = true
    replayLabel = '看准此刻亮起的葡萄'
    replayDisabled = true
  } else if (!final && !practiceIsSafe()) {
    topLabel = '零点即将开始'
    topDisabled = true
    replayLabel = '马上就是正式仪式'
    replayDisabled = true
  } else if (final) {
    topLabel = '再练一次'
    replayLabel = '再练一次 12 秒'
  }

  const key = `${topLabel}|${topDisabled}|${replayLabel}|${replayDisabled}|${final}|${mode}`
  if (key === previousControlsKey) return
  previousControlsKey = key
  setText(els.practiceButtonLabel, topLabel)
  els.practiceButton.disabled = topDisabled
  setText(els.replayLabel, replayLabel)
  els.replayButton.disabled = replayDisabled
  els.nextButton.hidden = !(final && mode === 'real')
  els.practiceFlag.hidden = mode !== 'practice'
}

function atmosphereFor(state: RitualState): string {
  if (mode === 'practice') return 'paper'
  if (state.phase === 'complete' || state.phase === 'missed') return 'midnight'
  if (state.phase === 'live' || state.phase === 'holding') return 'twilight'
  return 'paper'
}

function updateStaticSessionInfo(state: RitualState): void {
  const targetMs = activeSession().targetMs
  const final = state.phase === 'complete' || state.phase === 'missed'
  const year = new Date(targetMs).getFullYear()

  if (mode === 'practice') {
    setText(els.sessionKicker, '练习场')
    setText(els.sessionTime, '12 × 1 秒')
    setText(els.sessionDate, '开始前留 3 秒准备 · 可重复')
  } else {
    setText(
      els.sessionKicker,
      final ? '本轮结束' : state.phase === 'live' || state.phase === 'holding' ? '正在发生' : '下一场仪式',
    )
    setText(els.sessionTime, clockText(getRitualStart(targetMs)))
    setText(
      els.sessionDate,
      `${formatters.night.format(new Date(targetMs - 1_000))} · ${formatters.zone}`,
    )
    setText(els.brandYear, String(year))
  }
}

function updateAnnouncement(state: RitualState): void {
  const currentIndex = state.activeIndex
  const currentEaten =
    currentIndex !== null && state.slots[currentIndex].state === 'eaten'
  const key = [
    mode,
    state.phase,
    currentIndex ?? '-',
    currentEaten ? 'eaten' : 'open',
    state.eatenCount,
  ].join('|')
  if (key === announcedKey) return
  announcedKey = key

  let text = ''
  if (state.phase === 'armed') {
    text = `${mode === 'practice' ? '练习即将开始' : '准备'}，第一颗将在 ${Math.ceil(
      state.msToStart / 1_000,
    )} 秒后亮起`
  } else if (state.phase === 'live' && currentIndex !== null) {
    text = currentEaten
      ? `第 ${currentIndex + 1} 颗已吃，等待下一颗`
      : `第 ${currentIndex + 1} 颗亮了，现在吃`
  } else if (state.phase === 'holding') {
    text = '十二颗全部吃完，等待零点'
  } else if (state.phase === 'complete') {
    text = mode === 'practice' ? '练习完成，十二颗全部吃完' : '零点到了，十二颗全部吃完，新年快乐'
  } else if (state.phase === 'missed') {
    text = `计时结束，吃到了 ${state.eatenCount} 颗`
  }
  if (text) els.announcer.textContent = text
}

function triggerRealFinal(state: RitualState): void {
  if (state.phase === 'complete') {
    celebration.start()
    audio.celebrate()
    if (navigator.vibrate) navigator.vibrate([35, 45, 90])
  }
}

function synchroniseWaitingTarget(now: number): void {
  if (mode !== 'real') return
  const oldState = getRitualState(realTargetMs, realAttempt.accepted, now)
  if (oldState.phase !== 'waiting' && oldState.phase !== 'armed') return
  const candidate = getNextNewYearMidnight(now)
  if (candidate === realTargetMs || candidate <= now) return
  realTargetMs = candidate
  realAttempt = { targetMs: candidate, accepted: new Set() }
  previousSlotSignature = ''
  previousCenterKey = ''
  previousControlsKey = ''
}

function refresh(): void {
  let now = Date.now()

  if (mode === 'practice' && practiceAttempt && now >= realTargetMs - RUN_MS && now < realTargetMs) {
    exitPractice(true)
    return
  }

  synchroniseWaitingTarget(now)
  now = Date.now()
  const session = activeSession()
  const state = getRitualState(session.targetMs, session.attempt.accepted, now)
  const targetChanged = previousTarget !== session.targetMs || previousMode !== mode

  renderGrapes(state)

  const currentSlot =
    state.activeIndex === null ? null : state.slots[state.activeIndex]
  const currentEaten = currentSlot?.state === 'eaten'
  els.dialProgress.style.setProperty('--slot-progress', String(state.slotProgress))
  const ritualProgress =
    state.phase === 'holding' || state.phase === 'complete'
      ? 1
      : state.phase === 'live' && state.activeIndex !== null
        ? (state.activeIndex + state.slotProgress) / GRAPE_COUNT
        : 0
  els.dialProgress.style.setProperty('--ritual-progress', String(ritualProgress))
  els.dialProgress.classList.toggle(
    'is-running',
    state.phase === 'live' && !currentEaten,
  )
  els.dialProgress.classList.toggle('is-full', state.phase === 'holding')

  renderCenter(state)
  updateStaticSessionInfo(state)
  updateControls(state)
  setText(els.instruction, instructionCopy(state))
  updateAnnouncement(state)

  const atmosphere = atmosphereFor(state)
  if (atmosphere !== previousAtmosphere) {
    previousAtmosphere = atmosphere
    els.body.dataset.atmosphere = atmosphere
    els.themeColor?.setAttribute(
      'content',
      atmosphere === 'paper' ? '#f1ecdf' : atmosphere === 'twilight' ? '#21141d' : '#0d0b12',
    )
  }
  els.body.dataset.phase = state.phase
  els.body.dataset.mode = mode

  const realFinalCrossed =
    !targetChanged &&
    mode === 'real' &&
    previousPhase !== null &&
    previousPhase !== 'complete' &&
    previousPhase !== 'missed' &&
    (state.phase === 'complete' || state.phase === 'missed')
  if (realFinalCrossed) triggerRealFinal(state)

  if (
    mode === 'practice' &&
    atmosphere !== 'paper' &&
    (state.phase === 'complete' || state.phase === 'missed')
  ) {
    celebration.stop()
  }

  if (
    state.phase === 'live' &&
    state.activeIndex !== null &&
    previousActiveIndex !== state.activeIndex
  ) {
    audio.tick(state.activeIndex)
  }
  if (state.phase === 'live' || state.phase === 'holding') {
    void wakeLock.setWanted(true)
  } else {
    void wakeLock.setWanted(false)
  }

  previousPhase = state.phase
  previousMode = mode
  previousActiveIndex = state.activeIndex
  previousTarget = session.targetMs
  schedule(state)
}

function schedule(state: RitualState): void {
  cancelAnimationFrame(rafId)
  window.clearTimeout(timerId)
  if (document.visibilityState !== 'visible') return

  if (state.phase === 'live' || state.phase === 'holding') {
    rafId = requestAnimationFrame(() => refresh())
    return
  }
  if (state.phase === 'complete' || state.phase === 'missed') return

  const now = Date.now()
  const targetMs = activeSession().targetMs
  // Fire just after the wall-clock boundary. The actual clock is still read
  // again inside refresh(), so timer jitter can never authorize a tap.
  const millisecondsToSecond = 1_000 - (now % 1_000) + 3
  const millisecondsToBoundary = Math.max(1, getRitualStart(targetMs) - now + 3)
  timerId = window.setTimeout(
    () => refresh(),
    Math.min(millisecondsToSecond, millisecondsToBoundary),
  )
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    refresh()
  } else {
    cancelAnimationFrame(rafId)
    window.clearTimeout(timerId)
  }
})

window.addEventListener('pageshow', () => refresh())

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined)
  })
}

refresh()
