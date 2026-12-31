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
  formatCountdown,
  getNextNewYearMidnight,
  getRitualStart,
  getRitualState,
  type RitualPhase,
  type RitualState,
} from './ritual'
import { ScreenWakeLock } from './wake-lock'

const WISH_KEY = 'doce.wishes.v1'
const SOUND_KEY = 'doce.sound.v2'
const WISH_LIMIT = 32
const MONTHS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']
const FALLBACK_WISHES = [
  '愿新的一年，平安顺遂。',
  '愿所爱之人，健康常伴。',
  '愿每一个普通日子，都有光。',
  '愿想做的事，慢慢有回音。',
  '愿走过的地方，都留下欢喜。',
  '愿家人围坐，灯火可亲。',
  '愿心里有热爱，脚下有远方。',
  '愿遇见的人，都温柔真诚。',
  '愿所有等待，都有好答案。',
  '愿忙碌之后，仍记得抬头看月亮。',
  '愿遗憾翻篇，好事如约。',
  '愿新的一年，比想象中更好。',
]

type Mode = 'real' | 'practice'

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Missing #${id}`)
  return element as T
}

function emptyWishes(): string[] {
  return Array.from({ length: GRAPE_COUNT }, () => '')
}

function cleanWish(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, WISH_LIMIT) : ''
}

function readWishes(): string[] {
  try {
    const raw = localStorage.getItem(WISH_KEY)
    if (!raw) return emptyWishes()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return emptyWishes()
    return Array.from({ length: GRAPE_COUNT }, (_, index) => cleanWish(parsed[index]))
  } catch {
    return emptyWishes()
  }
}

function storeWishes(nextWishes: string[]): void {
  try {
    localStorage.setItem(WISH_KEY, JSON.stringify(nextWishes.map(cleanWish)))
  } catch {
    // The editor still works for the current page if storage is unavailable.
  }
}

function readSoundPreference(): boolean {
  try {
    const stored = localStorage.getItem(SOUND_KEY)
    return stored === null ? true : stored === 'on'
  } catch {
    return true
  }
}

function storeSoundPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off')
  } catch {
    // Sound still toggles for this page even when storage is unavailable.
  }
}

let wishes = readWishes()
let realTargetMs = getNextNewYearMidnight(Date.now())
let practiceTargetMs: number | null = null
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
  wishesButton: byId<HTMLButtonElement>('wishes-button'),
  wishCount: byId('wish-count'),
  practiceButton: byId<HTMLButtonElement>('practice-button'),
  practiceButtonLabel: byId('practice-button-label'),
  soundButton: byId<HTMLButtonElement>('sound-button'),
  soundLabel: byId('sound-label'),
  stage: byId('stage'),
  dial: byId('dial'),
  dialProgress: byId('dial-progress'),
  grapeRing: byId('grape-ring'),
  primary: byId('primary-action'),
  eyebrow: byId('primary-eyebrow'),
  value: byId('primary-value'),
  note: byId('primary-note'),
  feedback: byId('stage-feedback'),
  sessionKicker: byId('session-kicker'),
  sessionTime: byId('session-time'),
  sessionDate: byId('session-date'),
  timeline: byId<HTMLOListElement>('timeline'),
  instruction: byId('instruction-text'),
  wishesCta: byId<HTMLButtonElement>('wishes-cta'),
  wishesCtaLabel: byId('wishes-cta-label'),
  nextButton: byId<HTMLButtonElement>('next-button'),
  wishDialog: byId<HTMLDialogElement>('wish-dialog'),
  wishForm: byId<HTMLFormElement>('wish-form'),
  wishFields: byId('wish-fields'),
  wishEditorCount: byId('wish-editor-count'),
  wishClose: byId<HTMLButtonElement>('wish-close'),
  toast: byId('toast'),
  announcer: byId('announcer'),
} as const

const grapeItems: HTMLElement[] = []
const timelineItems: HTMLLIElement[] = []
const wishInputs: HTMLInputElement[] = []

for (let index = 0; index < GRAPE_COUNT; index += 1) {
  const angle = index * 30
  const grape = document.createElement('span')
  grape.className = 'grape'
  grape.setAttribute('role', 'listitem')
  grape.style.setProperty('--angle', `${angle}deg`)
  grape.style.setProperty('--counter-angle', `${-angle}deg`)
  grape.style.setProperty('--order', String(index))
  grape.setAttribute('aria-label', `第 ${index + 1} 颗葡萄，等待`)
  grape.innerHTML = `
    <span class="grape__number">${String(index + 1).padStart(2, '0')}</span>
    <span class="grape__fruit" aria-hidden="true">
      <span class="grape__depth"></span>
      <span class="grape__shine"></span>
      <span class="grape__leaf"></span>
      <span class="grape__cut"></span>
    </span>
    <span class="grape__caption">等待</span>
  `
  els.grapeRing.append(grape)
  grapeItems.push(grape)

  const item = document.createElement('li')
  item.style.setProperty('--order', String(index))
  item.innerHTML = `<span>${String(index + 1).padStart(2, '0')}</span><i></i>`
  els.timeline.append(item)
  timelineItems.push(item)

  const field = document.createElement('label')
  field.className = 'wish-field'
  field.innerHTML = `
    <span class="wish-field__number">${String(index + 1).padStart(2, '0')} <small>${MONTHS[index]}</small></span>
    <input
      id="wish-${index}"
      name="wish-${index}"
      type="text"
      maxlength="${WISH_LIMIT}"
      autocomplete="off"
      placeholder="写下一个此刻最想记住的愿望"
      aria-label="第 ${index + 1} 个愿望"
    />
    <span class="wish-field__line" aria-hidden="true"></span>
  `
  els.wishFields.append(field)
  wishInputs.push(byId<HTMLInputElement>(`wish-${index}`))
}

function updateOrbit(): void {
  const width = els.dial.getBoundingClientRect().width
  els.dial.style.setProperty('--orbit', `${Math.round(width * 0.405)}px`)
}

new ResizeObserver(updateOrbit).observe(els.dial)
updateOrbit()

function currentTarget(): number {
  return mode === 'practice' && practiceTargetMs !== null ? practiceTargetMs : realTargetMs
}

function currentState(now = Date.now()): RitualState {
  return getRitualState(currentTarget(), now)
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
    new Intl.DateTimeFormat('zh-CN', { timeZoneName: 'shortOffset' })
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

function writtenWishCount(): number {
  return wishes.filter(Boolean).length
}

function updateWishCounters(): void {
  const count = writtenWishCount()
  els.wishCount.textContent = `${count}/12`
  els.wishEditorCount.textContent = `已写 ${count} / 12`
  els.wishesButton.classList.toggle('is-complete', count === GRAPE_COUNT)
}

let toastTimeout = 0

function showToast(message: string): void {
  window.clearTimeout(toastTimeout)
  els.toast.textContent = message
  els.toast.classList.add('is-visible')
  toastTimeout = window.setTimeout(() => els.toast.classList.remove('is-visible'), 3_200)
}

function updateEditorCount(): void {
  const count = wishInputs.filter((input) => input.value.trim()).length
  els.wishEditorCount.textContent = `已写 ${count} / 12`
  wishInputs.forEach((input) => input.closest('.wish-field')?.classList.toggle('has-value', Boolean(input.value.trim())))
}

function openWishEditor(): void {
  const state = currentState()
  if (mode === 'practice' || state.phase === 'live') {
    showToast(mode === 'practice' ? '先退出练习，再打开愿望簿。' : '愿望正在一秒一秒亮起，等零点后再来翻看。')
    return
  }
  wishInputs.forEach((input, index) => {
    input.value = wishes[index]
  })
  updateEditorCount()
  if (!els.wishDialog.open) els.wishDialog.showModal()
  window.setTimeout(() => wishInputs.find((input) => !input.value)?.focus() ?? wishInputs[0].focus(), 60)
}

function closeWishEditor(): void {
  if (els.wishDialog.open) els.wishDialog.close()
}

wishInputs.forEach((input) => input.addEventListener('input', updateEditorCount))
els.wishClose.addEventListener('click', closeWishEditor)
els.wishDialog.addEventListener('click', (event) => {
  if (event.target === els.wishDialog) closeWishEditor()
})
els.wishForm.addEventListener('submit', (event) => {
  event.preventDefault()
  wishes = wishInputs.map((input) => cleanWish(input.value))
  storeWishes(wishes)
  updateWishCounters()
  closeWishEditor()
  const count = writtenWishCount()
  showToast(count ? `收好了 ${count} 个愿望。它们只保存在这台设备上。` : '愿望簿已清空，零点时仍会为你亮起十二句祝福。')
  refresh()
})

els.wishesButton.addEventListener('click', openWishEditor)
els.wishesCta.addEventListener('click', openWishEditor)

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
    showToast('零点就在眼前，正式钟声马上开始。')
    return
  }
  mode = 'practice'
  practiceTargetMs = Date.now() + PRACTICE_LEAD_MS + RUN_MS
  celebration.stop()
  showToast('先留三秒准备。接下来十二秒，不用点任何东西，只听钟声。')
  refresh()
}

function exitPractice(preempted = false): void {
  if (mode !== 'practice') return
  mode = 'real'
  practiceTargetMs = null
  previousActiveIndex = null
  if (preempted) showToast('零点钟声开始，正式仪式接管画面。')
  refresh()
}

function togglePractice(): void {
  if (mode === 'practice') exitPractice()
  else startPractice()
}

els.practiceButton.addEventListener('click', togglePractice)
els.nextButton.addEventListener('click', () => {
  realTargetMs = getNextNewYearMidnight(Date.now())
  mode = 'real'
  practiceTargetMs = null
  celebration.stop()
  refresh()
})

function updateSoundButton(): void {
  els.soundButton.setAttribute('aria-pressed', String(soundEnabled))
  els.soundButton.classList.toggle('is-on', soundEnabled)
  els.soundButton.classList.toggle('needs-gesture', soundEnabled && !audio.isAwake)
  els.soundLabel.textContent = !soundEnabled
    ? '钟声 关'
    : audio.isAwake
      ? '钟声 开'
      : '轻触启用钟声'
}

let soundPointerStartedAsleep = false
document.addEventListener(
  'pointerdown',
  (event) => {
    const target = event.target
    if (
      soundEnabled &&
      !audio.isAwake &&
      target instanceof Element &&
      target.closest('#sound-button')
    ) {
      soundPointerStartedAsleep = true
    }
    void audio.unlock().then(updateSoundButton)
  },
  { capture: true },
)

els.soundButton.addEventListener('click', async () => {
  if (soundPointerStartedAsleep) {
    soundPointerStartedAsleep = false
    await audio.unlock()
    updateSoundButton()
    audio.preview()
    return
  }

  soundEnabled = !soundEnabled
  storeSoundPreference(soundEnabled)
  await audio.setEnabled(soundEnabled)
  updateSoundButton()
  if (soundEnabled) audio.preview()
})

updateSoundButton()
updateWishCounters()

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
let tollTimeout = 0

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text
}

function renderGrapes(state: RitualState): void {
  const signature = state.slots.map((slot) => slot.state[0]).join('')
  if (signature === previousSlotSignature) return
  previousSlotSignature = signature

  state.slots.forEach((slot, index) => {
    const grape = grapeItems[index]
    const timelineItem = timelineItems[index]
    for (const element of [grape, timelineItem]) {
      element.classList.toggle('is-active', slot.state === 'active')
      element.classList.toggle('is-eaten', slot.state === 'complete')
    }
    const caption =
      slot.state === 'active' ? '现在' : slot.state === 'complete' ? '已亮' : '等待'
    const captionElement = grape.querySelector<HTMLElement>('.grape__caption')
    if (captionElement) captionElement.textContent = caption
    grape.setAttribute('aria-label', `第 ${slot.number} 颗葡萄，${caption}`)
    timelineItem.setAttribute('aria-label', `第 ${slot.number} 秒，${caption}`)
  })
}

function wishFor(index: number): string {
  return wishes[index] || FALLBACK_WISHES[index]
}

function centerContent(
  state: RitualState,
  targetMs: number,
): { eyebrow: string; value: string; note: string; kind: 'countdown' | 'wish' | 'finish' | 'action' } {
  if (state.phase === 'waiting') {
    const countdown = formatCountdown(state.msToStart)
    return {
      eyebrow: countdown.days > 0 ? `${countdown.days} 天 · 距离第一声钟` : '距离第一声钟',
      value: countdown.time,
      note: `${clockText(getRitualStart(targetMs))} · 每秒一声钟`,
      kind: 'countdown',
    }
  }

  if (state.phase === 'armed') {
    return {
      eyebrow: mode === 'practice' ? '准备听钟声' : '把手放近一点',
      value: shortCountdown(state.msToStart),
      note: `${clockText(getRitualStart(targetMs))} · 第一声钟响起`,
      kind: 'countdown',
    }
  }

  if (state.phase === 'live' && state.activeIndex !== null) {
    const number = pad2(state.activeIndex + 1)
    return {
      eyebrow:
        mode === 'practice'
          ? `练习 · 第 ${number} 秒`
          : `第 ${number} 个愿望 · ${clockText(state.slots[state.activeIndex].startsAt)}`,
      value: wishFor(state.activeIndex),
      note:
        mode === 'practice'
          ? `第 ${number} 声钟 · 跟着这一秒，慢慢吃`
          : `听，第 ${number} 声钟 · 吃下这一颗`,
      kind: 'wish',
    }
  }

  return {
    eyebrow: mode === 'practice' ? '练习完成' : 'Feliz año nuevo',
    value: mode === 'practice' ? '钟声听完了' : '零点快乐',
    note:
      mode === 'practice'
        ? '正式仪式里，你只需要跟着钟声吃葡萄'
        : `${new Date(targetMs).getFullYear()} · 十二个愿望都已经亮起`,
    kind: 'finish',
  }
}

function renderCenter(state: RitualState): void {
  const targetMs = currentTarget()
  const content = centerContent(state, targetMs)
  const key = `${content.eyebrow}|${content.value}|${content.note}|${content.kind}`
  if (key !== previousCenterKey) {
    previousCenterKey = key
    setText(els.eyebrow, content.eyebrow)
    setText(els.value, content.value)
    setText(els.note, content.note)
    els.value.classList.toggle('is-countdown', content.kind === 'countdown')
    els.value.classList.toggle('is-wish', content.kind === 'wish')
    els.value.classList.toggle('is-long-wish', content.kind === 'wish' && content.value.length > 10)
    els.value.classList.toggle('is-very-long-wish', content.kind === 'wish' && content.value.length > 20)
    els.value.classList.toggle('is-finish', content.kind === 'finish')
    els.primary.setAttribute(
      'aria-label',
      content.kind === 'wish' ? `${content.eyebrow}，${content.value}。${content.note}` : `${content.eyebrow}，${content.value}，${content.note}`,
    )
  }
}

function instructionCopy(state: RitualState): string {
  if (mode === 'practice' && state.phase === 'armed') {
    return '先留三秒准备。第一声钟响起后，不用点任何东西，跟着钟声就好。'
  }
  if (state.phase === 'waiting') {
    return '先写好十二个愿望。零点前十二秒，每秒一声钟、一个愿望，你只管吃葡萄。'
  }
  if (state.phase === 'armed') {
    return '不要着急。第一声钟会在 23:59:48 准时响起。'
  }
  if (state.phase === 'live') {
    return state.activeIndex === 0
      ? '第一声钟响了。吃下第一颗葡萄，听第一个愿望。'
      : '钟声正在自己往下走。看着亮起的愿望，吃下这一颗葡萄。'
  }
  return mode === 'practice'
    ? '十二声钟已经听完。正式仪式时，仍然什么都不用点。'
    : '零点到了。十二声钟、十二颗葡萄、十二个愿望，都在这一刻完成。'
}

function updateControls(state: RitualState): void {
  const final = state.phase === 'complete'
  let practiceLabel = '练习 12 秒'
  let practiceDisabled = false
  const count = writtenWishCount()

  if (mode === 'practice') {
    practiceLabel = '退出练习'
  } else if (state.phase === 'live') {
    practiceLabel = '钟声进行中'
    practiceDisabled = true
  } else if (!final && !practiceIsSafe()) {
    practiceLabel = '零点钟声将至'
    practiceDisabled = true
  } else if (final) {
    practiceLabel = '再听一遍钟声'
  }

  const wishesLocked = mode === 'practice' || state.phase === 'live'
  let ctaLabel = '写下十二个愿望'
  if (count > 0 && count < GRAPE_COUNT) ctaLabel = `继续写愿望 · ${count}/12`
  if (count === GRAPE_COUNT) ctaLabel = '查看十二个愿望'
  if (mode === 'practice') ctaLabel = '练习进行中'
  else if (state.phase === 'live') ctaLabel = '愿望正在亮起'
  else if (final) ctaLabel = '再看一眼十二个愿望'

  const key = `${practiceLabel}|${practiceDisabled}|${ctaLabel}|${wishesLocked}|${final}|${mode}|${count}`
  if (key === previousControlsKey) return
  previousControlsKey = key
  setText(els.practiceButtonLabel, practiceLabel)
  els.practiceButton.disabled = practiceDisabled
  setText(els.wishesCtaLabel, ctaLabel)
  els.wishesCta.disabled = wishesLocked
  els.wishesButton.disabled = wishesLocked
  els.nextButton.hidden = !(final && mode === 'real')
  els.practiceFlag.hidden = mode !== 'practice'
}

function atmosphereFor(state: RitualState): string {
  if (mode === 'practice') return 'paper'
  if (state.phase === 'complete') return 'midnight'
  if (state.phase === 'live') return 'twilight'
  return 'paper'
}

function updateStaticSessionInfo(state: RitualState): void {
  if (mode === 'practice') {
    setText(els.sessionKicker, '练习场')
    setText(els.sessionTime, '12 声钟')
    setText(els.sessionDate, '开始前留 3 秒准备 · 不用点击')
    return
  }
  const final = state.phase === 'complete'
  setText(els.sessionKicker, final ? '钟声已落' : state.phase === 'live' ? '正在发生' : '下一场仪式')
  setText(els.sessionTime, clockText(getRitualStart(realTargetMs)))
  setText(
    els.sessionDate,
    `${formatters.night.format(new Date(realTargetMs - 1_000))} · ${formatters.zone}`,
  )
  setText(els.brandYear, String(new Date(realTargetMs).getFullYear()))
}

function updateAnnouncement(state: RitualState): void {
  const key = [mode, state.phase, state.activeIndex ?? '-', previousActiveIndex ?? '-'].join('|')
  if (key === announcedKey) return
  announcedKey = key

  let text = ''
  if (state.phase === 'armed') {
    text = `${mode === 'practice' ? '练习即将开始' : '准备'}，第一声钟将在 ${Math.ceil(state.msToStart / 1_000)} 秒后响起`
  } else if (state.phase === 'live' && state.activeIndex !== null) {
    text = `第 ${state.activeIndex + 1} 声钟。${wishFor(state.activeIndex)}`
  } else if (state.phase === 'complete') {
    text = mode === 'practice' ? '十二声钟练习完成' : '零点到了，十二声钟和十二个愿望已经完成，新年快乐'
  }
  if (text) els.announcer.textContent = text
}

function pulseBell(toll: string): void {
  window.clearTimeout(tollTimeout)
  els.stage.dataset.toll = toll
  els.stage.classList.remove('is-tolling')
  void els.stage.offsetWidth
  els.stage.classList.add('is-tolling')
  tollTimeout = window.setTimeout(() => els.stage.classList.remove('is-tolling'), 900)
}

function synchroniseWaitingTarget(now: number): void {
  if (mode !== 'real') return
  const oldState = getRitualState(realTargetMs, now)
  if (oldState.phase !== 'waiting' && oldState.phase !== 'armed') return
  const candidate = getNextNewYearMidnight(now)
  if (candidate === realTargetMs || candidate <= now) return
  realTargetMs = candidate
  previousSlotSignature = ''
  previousCenterKey = ''
  previousControlsKey = ''
}

function triggerFinal(state: RitualState): void {
  audio.midnight()
  if (navigator.vibrate) navigator.vibrate(mode === 'real' ? [45, 60, 120] : 40)
  if (mode === 'real' && state.phase === 'complete') celebration.start()
  pulseBell(mode === 'real' ? 'midnight' : 'practice-complete')
}

function refresh(): void {
  let now = Date.now()

  if (mode === 'practice' && practiceTargetMs !== null && now >= realTargetMs - RUN_MS && now < realTargetMs) {
    exitPractice(true)
    return
  }

  synchroniseWaitingTarget(now)
  now = Date.now()
  const targetMs = currentTarget()
  const state = getRitualState(targetMs, now)
  const targetChanged = previousTarget !== targetMs || previousMode !== mode

  renderGrapes(state)
  const ritualProgress =
    state.phase === 'complete'
      ? 1
      : state.phase === 'live' && state.activeIndex !== null
        ? (state.activeIndex + state.slotProgress) / GRAPE_COUNT
        : 0
  els.dialProgress.style.setProperty('--ritual-progress', String(ritualProgress))
  els.dialProgress.classList.toggle('is-running', state.phase === 'live')
  els.dialProgress.classList.toggle('is-full', state.phase === 'complete')

  renderCenter(state)
  updateStaticSessionInfo(state)
  updateControls(state)
  setText(els.instruction, instructionCopy(state))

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

  const activeChanged =
    state.phase === 'live' &&
    state.activeIndex !== null &&
    (previousActiveIndex !== state.activeIndex || targetChanged)

  if (activeChanged && state.activeIndex !== null) {
    audio.ring(state.activeIndex)
    pulseBell(String(state.activeIndex + 1))
    updateAnnouncement(state)
  }

  const finalCrossed =
    !targetChanged &&
    previousPhase !== null &&
    previousPhase !== 'complete' &&
    state.phase === 'complete'
  if (finalCrossed) {
    updateAnnouncement(state)
    triggerFinal(state)
  }

  void wakeLock.setWanted(state.phase === 'live')

  previousPhase = state.phase
  previousMode = mode
  previousActiveIndex = state.phase === 'live' ? state.activeIndex : null
  previousTarget = targetMs
  schedule(state)
}

function schedule(state: RitualState): void {
  cancelAnimationFrame(rafId)
  window.clearTimeout(timerId)
  if (document.visibilityState !== 'visible') return

  if (state.phase === 'live') {
    rafId = requestAnimationFrame(() => refresh())
    return
  }
  if (state.phase === 'complete') return

  const now = Date.now()
  const targetMs = currentTarget()
  const millisecondsToSecond = 1_000 - (now % 1_000) + 3
  const millisecondsToBoundary = Math.max(1, getRitualStart(targetMs) - now + 3)
  timerId = window.setTimeout(
    () => refresh(),
    Math.min(millisecondsToSecond, millisecondsToBoundary),
  )
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    previousActiveIndex = null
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
