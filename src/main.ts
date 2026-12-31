import '@fontsource/dm-mono/latin-400.css'
import '@fontsource/dm-mono/latin-500.css'
import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
import '@fontsource/sora/latin-500.css'
import '@fontsource/sora/latin-600.css'
import '@fontsource/sora/latin-700.css'
import './style.css'

import { AudioDirector, type AudioSettings } from './audio'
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
import { MidnightScene } from './scene'
import { ScreenWakeLock } from './wake-lock'

const WISH_KEY = 'doce.wishes.v1'
const AUDIO_KEY = 'doce.audio.v2'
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

function storeWishes(next: string[]): void {
  try {
    localStorage.setItem(WISH_KEY, JSON.stringify(next.map(cleanWish)))
  } catch {
    // The editor still works for this page if storage is unavailable.
  }
}

const DEFAULT_AUDIO: AudioSettings = {
  musicEnabled: true,
  bellEnabled: true,
  musicVolume: 0.35,
  bellVolume: 0.8,
}

function readAudioSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(AUDIO_KEY)
    if (!raw) return { ...DEFAULT_AUDIO }
    const parsed = JSON.parse(raw) as Partial<AudioSettings>
    return {
      musicEnabled: parsed.musicEnabled !== false,
      bellEnabled: parsed.bellEnabled !== false,
      musicVolume:
        typeof parsed.musicVolume === 'number'
          ? Math.min(1, Math.max(0, parsed.musicVolume))
          : DEFAULT_AUDIO.musicVolume,
      bellVolume:
        typeof parsed.bellVolume === 'number'
          ? Math.min(1, Math.max(0, parsed.bellVolume))
          : DEFAULT_AUDIO.bellVolume,
    }
  } catch {
    return { ...DEFAULT_AUDIO }
  }
}

function storeAudioSettings(settings: AudioSettings): void {
  try {
    localStorage.setItem(AUDIO_KEY, JSON.stringify(settings))
  } catch {
    // Audio settings remain active for the current page.
  }
}

const bootNow = Date.now()
let wishes = readWishes()
let audioSettings = readAudioSettings()
let realTargetMs = getNextNewYearMidnight(bootNow)
let practiceTargetMs: number | null = null
let mode: Mode = 'real'
let entered = getRitualState(realTargetMs, bootNow).phase === 'live'
let audioEntered = false
let wakeLockWanted = false

const scene = new MidnightScene(byId<HTMLCanvasElement>('scene-canvas'))
const audio = new AudioDirector()
audio.configure(audioSettings)
const wakeLock = new ScreenWakeLock()

const els = {
  body: document.body,
  coverYear: byId('cover-year'),
  enterButton: byId<HTMLButtonElement>('enter-button'),
  enterLabel: byId('enter-label'),
  enterNote: byId('enter-note'),
  stage: byId('app'),
  brandYear: byId('brand-year'),
  practiceFlag: byId('practice-flag'),
  wishesButton: byId<HTMLButtonElement>('wishes-button'),
  wishCount: byId('wish-count'),
  practiceButton: byId<HTMLButtonElement>('practice-button'),
  practiceButtonLabel: byId('practice-button-label'),
  soundButton: byId<HTMLButtonElement>('sound-button'),
  soundLabel: byId('sound-label'),
  phaseNumber: byId('phase-number'),
  eyebrow: byId('time-eyebrow'),
  value: byId('primary-value'),
  wishDisplay: byId('wish-display'),
  note: byId('primary-note'),
  ruleProgress: byId('rule-progress'),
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
  audioDialog: byId<HTMLDialogElement>('audio-dialog'),
  audioClose: byId<HTMLButtonElement>('audio-close'),
  musicToggle: byId<HTMLButtonElement>('music-toggle'),
  bellToggle: byId<HTMLButtonElement>('bell-toggle'),
  musicVolume: byId<HTMLInputElement>('music-volume'),
  bellVolume: byId<HTMLInputElement>('bell-volume'),
  toast: byId('toast'),
  announcer: byId('announcer'),
} as const

const grapeItems: HTMLElement[] = []
const timelineItems: HTMLLIElement[] = []
const wishInputs: HTMLInputElement[] = []

// The hidden list mirrors each second for screen readers and the bottom timeline.
for (let index = 0; index < GRAPE_COUNT; index += 1) {
  const marker = document.createElement('span')
  marker.className = 'sr-only'
  marker.setAttribute('role', 'listitem')
  marker.textContent = `第 ${index + 1} 颗葡萄`
  document.body.append(marker)
  grapeItems.push(marker)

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
  night: new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }),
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
  if (totalSeconds >= 60) return `${pad2(Math.floor(totalSeconds / 60))}:${pad2(totalSeconds % 60)}`
  return `00:${pad2(totalSeconds)}`
}

function writtenWishCount(): number {
  return wishes.filter(Boolean).length
}

function wishFor(index: number): string {
  return wishes[index] || FALLBACK_WISHES[index]
}

let toastTimeout = 0

function showToast(message: string): void {
  window.clearTimeout(toastTimeout)
  els.toast.textContent = message
  els.toast.classList.add('is-visible')
  toastTimeout = window.setTimeout(() => els.toast.classList.remove('is-visible'), 3_400)
}

function updateWishCounters(): void {
  const count = writtenWishCount()
  els.wishCount.textContent = `${count}/12`
  els.wishEditorCount.textContent = `已写 ${count} / 12`
  els.wishesButton.classList.toggle('is-complete', count === GRAPE_COUNT)
}

function updateEditorCount(): void {
  const count = wishInputs.filter((input) => input.value.trim()).length
  els.wishEditorCount.textContent = `已写 ${count} / 12`
  wishInputs.forEach((input) => input.closest('.wish-field')?.classList.toggle('has-value', Boolean(input.value.trim())))
}

function openWishEditor(): void {
  const state = currentState()
  if (mode === 'practice' || state.phase === 'live') {
    showToast(mode === 'practice' ? '先退出练习，再打开愿望簿。' : '愿望正在一秒一秒亮起，等零点后再翻看。')
    return
  }
  wishInputs.forEach((input, index) => {
    input.value = wishes[index]
  })
  updateEditorCount()
  if (!els.wishDialog.open) els.wishDialog.showModal()
  window.setTimeout(() => (wishInputs.find((input) => !input.value) ?? wishInputs[0]).focus(), 80)
}

function closeDialog(dialog: HTMLDialogElement): void {
  if (dialog.open) dialog.close()
}

wishInputs.forEach((input) => input.addEventListener('input', updateEditorCount))
els.wishClose.addEventListener('click', () => closeDialog(els.wishDialog))
els.wishDialog.addEventListener('click', (event) => {
  if (event.target === els.wishDialog) closeDialog(els.wishDialog)
})
els.wishForm.addEventListener('submit', (event) => {
  event.preventDefault()
  wishes = wishInputs.map((input) => cleanWish(input.value))
  storeWishes(wishes)
  updateWishCounters()
  closeDialog(els.wishDialog)
  const count = writtenWishCount()
  showToast(count ? `收好了 ${count} 个愿望，它们只留在这台设备上。` : '愿望簿已清空，零点时仍会亮起十二句祝福。')
  refresh()
})
els.wishesButton.addEventListener('click', openWishEditor)
els.wishesCta.addEventListener('click', openWishEditor)

function updateAudioUi(): void {
  const { musicEnabled, bellEnabled, musicVolume, bellVolume } = audioSettings
  els.musicToggle.setAttribute('aria-pressed', String(musicEnabled))
  els.bellToggle.setAttribute('aria-pressed', String(bellEnabled))
  els.musicToggle.querySelector('b')!.textContent = `音乐 ${musicEnabled ? '开' : '关'}`
  els.bellToggle.querySelector('b')!.textContent = `钟声 ${bellEnabled ? '开' : '关'}`
  els.musicVolume.value = String(Math.round(musicVolume * 100))
  els.bellVolume.value = String(Math.round(bellVolume * 100))
  els.musicVolume.style.setProperty('--value', String(Math.round(musicVolume * 100)))
  els.bellVolume.style.setProperty('--value', String(Math.round(bellVolume * 100)))
  els.soundButton.classList.toggle('is-muted', !musicEnabled && !bellEnabled)
  els.soundLabel.textContent = musicEnabled && bellEnabled ? '音乐 · 钟声' : musicEnabled ? '音乐' : bellEnabled ? '钟声' : '静音'
}

function persistAudio(): void {
  storeAudioSettings(audioSettings)
  audio.configure(audioSettings)
  updateAudioUi()
}

els.soundButton.addEventListener('click', () => {
  if (!els.audioDialog.open) els.audioDialog.showModal()
})
els.audioClose.addEventListener('click', () => closeDialog(els.audioDialog))
els.audioDialog.addEventListener('click', (event) => {
  if (event.target === els.audioDialog) closeDialog(els.audioDialog)
})
els.musicToggle.addEventListener('click', () => {
  audioSettings = { ...audioSettings, musicEnabled: !audioSettings.musicEnabled }
  persistAudio()
})
els.bellToggle.addEventListener('click', () => {
  audioSettings = { ...audioSettings, bellEnabled: !audioSettings.bellEnabled }
  persistAudio()
  if (audioSettings.bellEnabled) audio.previewBell()
})
els.musicVolume.addEventListener('input', () => {
  audioSettings = { ...audioSettings, musicVolume: Number(els.musicVolume.value) / 100 }
  persistAudio()
})
els.bellVolume.addEventListener('input', () => {
  audioSettings = { ...audioSettings, bellVolume: Number(els.bellVolume.value) / 100 }
  persistAudio()
})

updateAudioUi()
updateWishCounters()

async function startAudioFromGesture(): Promise<boolean> {
  if (!audioEntered) {
    audioEntered = true
    audio.configure(audioSettings)
  }
  const ready = await audio.enter()
  if (ready) audio.configure(audioSettings)
  return ready
}

document.addEventListener(
  'pointerdown',
  () => {
    if (entered && !audioEntered) {
      void startAudioFromGesture().then((ready) => {
        els.body.dataset.audioReady = String(ready)
        if (!audio.isReady) showToast('音乐文件暂时没有载入，视觉仪式不受影响。')
        refresh()
      })
    } else if (audioEntered && !audio.isAwake) {
      void audio.resume()
    }
  },
  { capture: true },
)

els.enterButton.addEventListener('click', async () => {
  els.enterButton.disabled = true
  els.enterLabel.textContent = '正在调好今夜的声音…'
  const ready = await startAudioFromGesture()
  els.body.dataset.audioReady = String(ready)
  els.enterLabel.textContent = ready ? '音乐与钟声已就绪' : '无声进入今夜'
  els.enterNote.textContent = ready ? '马德里钟声与原创配乐已就绪' : '声音文件未载入，仍可无声进入'
  await new Promise((resolve) => window.setTimeout(resolve, ready ? 240 : 650))
  entered = true
  els.body.dataset.entered = 'true'
  refresh()
  window.setTimeout(() => els.practiceButton.focus({ preventScroll: true }), 850)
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
    showToast('零点就在眼前，正式钟声马上开始。')
    return
  }
  mode = 'practice'
  practiceTargetMs = Date.now() + PRACTICE_LEAD_MS + RUN_MS
  showToast('先留三秒准备。接下来十二秒不用点击，只听钟声。')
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
  refresh()
})

let announcedKey = ''
let previousPhase: RitualPhase | null = null
let previousMode: Mode | null = null
let previousActiveIndex: number | null = null
let previousTarget: number | null = null
let previousSlotSignature = ''
let previousTimeKey = ''
let previousControlsKey = ''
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
    for (const element of [grapeItems[index], timelineItems[index]]) {
      element.classList.toggle('is-active', slot.state === 'active')
      element.classList.toggle('is-eaten', slot.state === 'complete')
    }
    grapeItems[index].setAttribute(
      'aria-label',
      `第 ${slot.number} 颗葡萄，${slot.state === 'active' ? '现在' : slot.state === 'complete' ? '已亮' : '等待'}`,
    )
    timelineItems[index].setAttribute(
      'aria-label',
      `第 ${slot.number} 秒，${slot.state === 'active' ? '现在' : slot.state === 'complete' ? '已亮' : '等待'}`,
    )
  })
}

function renderTimeBlock(state: RitualState, targetMs: number): void {
  let key = ''
  let eyebrow = ''
  let value = ''
  let note = ''
  let wish = ''
  let valueClass = ''

  if (state.phase === 'waiting') {
    const countdown = formatCountdown(state.msToStart)
    key = `waiting:${countdown.days}:${countdown.time}`
    eyebrow = countdown.days > 0 ? `${countdown.days} 天 · 距离第一声钟` : 'LA CUENTA ATRÁS · 距离第一声钟'
    value = countdown.time
    note = `${clockText(getRitualStart(targetMs))} · 每秒一声马德里钟`
  } else if (state.phase === 'armed') {
    key = `armed:${Math.ceil(state.msToStart / 1_000)}`
    eyebrow = mode === 'practice' ? 'ENSAYO · 准备听钟声' : 'PREPARADOS · 把手放近一点'
    value = shortCountdown(state.msToStart)
    note = `${mode === 'practice' ? '三秒后' : clockText(getRitualStart(targetMs))} · 第一声钟响起`
    valueClass = 'is-short'
  } else if (state.phase === 'live' && state.activeIndex !== null) {
    const number = pad2(state.activeIndex + 1)
    key = `live:${mode}:${state.activeIndex}:${wishFor(state.activeIndex)}`
    eyebrow =
      mode === 'practice'
        ? `ENSAYO · 第 ${number} 秒`
        : `第 ${number} 个愿望 · ${clockText(state.slots[state.activeIndex].startsAt)}`
    value = number
    wish = wishFor(state.activeIndex)
    note =
      mode === 'practice'
        ? `第 ${number} 声钟 · 跟着这一秒，慢慢吃`
        : `听，第 ${number} 声马德里钟 · 吃下这一颗`
  } else {
    const year = new Date(targetMs).getFullYear()
    key = `complete:${mode}:${year}`
    eyebrow = mode === 'practice' ? 'ENSAYO COMPLETO' : 'FELIZ AÑO NUEVO'
    value = mode === 'practice' ? 'FIN' : String(year)
    wish = mode === 'practice' ? '钟声听完了' : '零点快乐'
    note =
      mode === 'practice'
        ? '正式仪式里，你只需要跟着钟声吃葡萄'
        : `${year} · 十二个愿望已经在零点亮起`
    valueClass = 'is-year'
  }

  setText(els.phaseNumber, state.phase === 'complete' ? '00' : pad2((state.activeIndex ?? -1) + 1))
  if (key !== previousTimeKey) {
    previousTimeKey = key
    setText(els.eyebrow, eyebrow)
    setText(els.value, value)
    setText(els.note, note)
    els.value.className = `time-block__value ${valueClass}`.trim()
    if (wish) {
      els.wishDisplay.hidden = false
      els.wishDisplay.textContent = wish
      els.wishDisplay.classList.toggle('is-long', wish.length > 10)
      els.wishDisplay.style.animation = 'none'
      void els.wishDisplay.offsetWidth
      els.wishDisplay.style.animation = ''
    } else {
      els.wishDisplay.hidden = true
      els.wishDisplay.textContent = ''
    }
  }
}

function instructionCopy(state: RitualState): string {
  if (mode === 'practice' && state.phase === 'armed') {
    return '先留三秒准备。第一声钟响起后，不用点任何东西，跟着钟声就好。'
  }
  if (state.phase === 'waiting') {
    return '先写下十二个愿望。零点前十二秒，每秒一声马德里钟、一个愿望，你只管吃葡萄。'
  }
  if (state.phase === 'armed') return '不要着急。第一声钟会在 23:59:48 准时响起。'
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
  const count = writtenWishCount()
  let practiceLabel = '练习 12 秒'
  let practiceDisabled = false
  if (mode === 'practice') {
    practiceLabel = '退出练习'
  } else if (state.phase === 'live') {
    practiceLabel = '钟声进行中'
    practiceDisabled = true
  } else if (!final && !practiceIsSafe()) {
    practiceLabel = '钟声将至'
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

function updateSessionInfo(state: RitualState): void {
  if (mode === 'practice') {
    setText(els.sessionKicker, 'ENSAYO · 练习场')
    setText(els.sessionTime, '12 声钟')
    setText(els.sessionDate, '留 3 秒准备 · 不用点击')
    return
  }
  setText(
    els.sessionKicker,
    state.phase === 'complete' ? 'LAS CAMPANADAS · 钟声已落' : state.phase === 'live' ? 'MEDIANOCHE · 正在发生' : 'PRÓXIMA CITA · 下一场',
  )
  setText(els.sessionTime, clockText(getRitualStart(realTargetMs)))
  setText(els.sessionDate, `${formatters.night.format(new Date(realTargetMs - 1_000))} · ${formatters.zone}`)
}

function updateAnnouncement(state: RitualState): void {
  const key = [mode, state.phase, state.activeIndex ?? '-'].join('|')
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
  previousTimeKey = ''
  previousControlsKey = ''
}

function triggerFinal(): void {
  if (navigator.vibrate) navigator.vibrate(mode === 'real' ? [45, 60, 120] : 40)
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
  renderTimeBlock(state, targetMs)
  updateSessionInfo(state)
  updateControls(state)
  setText(els.instruction, instructionCopy(state))

  const overallProgress =
    state.phase === 'complete'
      ? 1
      : state.phase === 'live' && state.activeIndex !== null
        ? (state.activeIndex + state.slotProgress) / GRAPE_COUNT
        : 0
  els.ruleProgress.style.transform = `scaleX(${overallProgress})`
  scene.setState({
    phase: state.phase,
    activeIndex: state.phase === 'live' ? state.activeIndex : null,
    progress: overallProgress,
    practice: mode === 'practice',
  })

  const activeChanged =
    state.phase === 'live' &&
    state.activeIndex !== null &&
    (previousActiveIndex !== state.activeIndex || targetChanged)
  if (activeChanged && state.activeIndex !== null) {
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
    triggerFinal()
  }

  if (audioEntered) {
    audio.configure(audioSettings)
    audio.sync({
      phase: state.phase,
      targetMs,
      nowMs: now,
      practice: mode === 'practice',
      slots: state.slots,
    })
  }

  const shouldWake = state.phase === 'live' && entered
  if (shouldWake !== wakeLockWanted) {
    wakeLockWanted = shouldWake
    void wakeLock.setWanted(shouldWake)
  }

  els.body.dataset.phase = state.phase
  els.body.dataset.mode = mode
  els.body.dataset.live = String(state.phase === 'live')
  els.body.dataset.entered = String(entered)
  previousPhase = state.phase
  previousMode = mode
  previousActiveIndex = state.phase === 'live' ? state.activeIndex : null
  previousTarget = targetMs
  schedule(state)
}

function schedule(state: RitualState): void {
  cancelAnimationFrame(rafId)
  window.clearTimeout(timerId)
  if (document.hidden) return
  if (state.phase === 'live') {
    rafId = requestAnimationFrame(() => refresh())
    return
  }
  if (state.phase === 'complete') return
  const now = Date.now()
  const millisecondsToSecond = 1_000 - (now % 1_000) + 3
  const millisecondsToBoundary = Math.max(1, getRitualStart(currentTarget()) - now + 3)
  timerId = window.setTimeout(() => refresh(), Math.min(millisecondsToSecond, millisecondsToBoundary))
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (audioEntered) void audio.resume()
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

els.coverYear.textContent = String(new Date(realTargetMs).getFullYear())
refresh()
