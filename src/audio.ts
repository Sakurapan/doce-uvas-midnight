export interface AudioSettings {
  musicEnabled: boolean
  bellEnabled: boolean
  musicVolume: number
  bellVolume: number
}

export interface AudioSyncState {
  phase: 'waiting' | 'armed' | 'live' | 'complete'
  targetMs: number
  nowMs: number
  practice: boolean
  slots: Array<{ startsAt: number }>
}

const LOOKAHEAD_MS = 20_000
const CODA_START_BEFORE_TARGET_MS = 14_000
const CODA_TAIL_MS = 8_000

function audioUrls(name: 'noche' | 'medianoche'): string[] {
  const ogg = window.document.createElement('audio').canPlayType('audio/ogg; codecs="opus"')
  const order = ogg ? ['ogg', 'mp3'] : ['mp3', 'ogg']
  return order.map((extension) => new URL(`audio/${name}.${extension}`, document.baseURI).href)
}

export class AudioDirector {
  private context: AudioContext | null = null
  private settings: AudioSettings = {
    musicEnabled: true,
    bellEnabled: true,
    musicVolume: 0.35,
    bellVolume: 0.8,
  }
  private buffers: Partial<Record<'loop' | 'coda', AudioBuffer>> = {}
  private loadPromise: Promise<boolean> | null = null
  private loopSource: AudioBufferSourceNode | null = null
  private loopGain: GainNode | null = null
  private codaGain: GainNode | null = null
  private duckGain: GainNode | null = null
  private musicMaster: GainNode | null = null
  private bellMaster: GainNode | null = null
  private scheduled = new Set<string>()
  private codaSources = new Set<AudioBufferSourceNode>()
  private entered = false

  get isAwake(): boolean {
    return this.context?.state === 'running'
  }

  get isReady(): boolean {
    return Boolean(this.buffers.loop && this.buffers.coda && this.loopSource)
  }

  get currentSettings(): AudioSettings {
    return { ...this.settings }
  }

  configure(next: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...next }
    const now = this.context?.currentTime ?? 0
    this.musicMaster?.gain.setTargetAtTime(
      this.settings.musicEnabled ? this.settings.musicVolume * 1.3 : 0,
      now,
      0.045,
    )
    this.bellMaster?.gain.setTargetAtTime(
      this.settings.bellEnabled ? this.settings.bellVolume : 0,
      now,
      0.025,
    )
  }

  /**
   * Must be called synchronously from a user gesture. It resumes the audio
   * context first and then loads the compact local assets.
   */
  async enter(): Promise<boolean> {
    this.entered = true
    const context = this.getContext()
    if (!context) return false
    try {
      await context.resume()
    } catch {
      // Loading can still finish; the next gesture retries resume().
    }
    const loaded = await this.load()
    if (loaded) this.startLoop()
    this.configure(this.settings)
    return loaded
  }

  async resume(): Promise<boolean> {
    if (!this.entered) return false
    const context = this.getContext()
    if (!context) return false
    if (context.state === 'suspended') await context.resume().catch(() => undefined)
    if (this.isReady) this.startLoop()
    return this.isAwake
  }

  previewBell(): void {
    if (!this.context) return
    this.playCue(this.context.currentTime + 0.015, 0)
  }

  /**
   * Schedules all still-future bells and the fixed music coda ahead of time.
   * Calls are idempotent, so the visual loop may call this every frame.
   */
  sync(state: AudioSyncState): void {
    if (!this.context || !this.isReady || this.context.state !== 'running') return
    const context = this.context
    const key = `${state.practice ? 'practice' : 'real'}:${state.targetMs}`
    if (this.scheduled.has(key)) return

    const firstSlot = state.slots[0]?.startsAt ?? state.targetMs - 12_000
    const scheduleAt = firstSlot - (state.practice ? 5_000 : LOOKAHEAD_MS)
    if (state.nowMs < scheduleAt) return
    this.scheduled.add(key)

    const toContextTime = (timestamp: number) =>
      context.currentTime + (timestamp - state.nowMs) / 1_000
    const gate = Math.max(context.currentTime, toContextTime(firstSlot))
    const target = Math.max(context.currentTime, toContextTime(state.targetMs))

    state.slots.forEach((slot, index) => {
      const when = toContextTime(slot.startsAt)
      if (when < context.currentTime - 0.04 || slot.startsAt >= state.targetMs) return
      this.playCue(Math.max(context.currentTime + 0.012, when), index)
    })

    // Midnight resolves into a soft felt-piano chord in the same key.
    this.playMidnightChord(Math.max(context.currentTime + 0.012, target))

    if (!state.practice) {
      const codaStartsAt = toContextTime(state.targetMs - CODA_START_BEFORE_TARGET_MS)
      const codaOffset = Math.max(0, context.currentTime - codaStartsAt)
      if (codaOffset < 21.2) this.startCoda(Math.max(context.currentTime + 0.02, codaStartsAt), codaOffset)
    }

    if (this.duckGain) {
      const firstFuture = Math.max(context.currentTime + 0.012, gate)
      this.duckGain.gain.cancelScheduledValues(context.currentTime)
      this.duckGain.gain.setTargetAtTime(1, context.currentTime, 0.06)
      this.duckGain.gain.setTargetAtTime(0.82, Math.max(context.currentTime + 0.02, firstFuture - 0.08), 0.16)
      this.duckGain.gain.setTargetAtTime(1.06, Math.max(context.currentTime + 0.04, target), 0.5)
      this.duckGain.gain.setTargetAtTime(1, target + 1.6, 0.9)
    }

    if (this.loopGain && !state.practice) {
      const codaStart = toContextTime(state.targetMs - CODA_START_BEFORE_TARGET_MS)
      if (codaStart >= context.currentTime - 0.05) {
        this.loopGain.gain.cancelScheduledValues(context.currentTime)
        this.loopGain.gain.setTargetAtTime(0, Math.max(context.currentTime, codaStart - 0.1), 0.55)
        const codaEnd = toContextTime(state.targetMs + CODA_TAIL_MS)
        if (codaEnd > context.currentTime) {
          this.loopGain.gain.setTargetAtTime(1, codaEnd + 0.4, 1.15)
        }
      }
    }
  }

  private async load(): Promise<boolean> {
    if (this.isReady) return true
    if (this.loadPromise) return this.loadPromise
    const context = this.getContext()
    if (!context) return false

    this.loadPromise = (async () => {
      try {
        const [loop, coda] = await Promise.all([
          this.loadBuffer('noche'),
          this.loadBuffer('medianoche'),
        ])
        this.buffers = { loop, coda }
        this.createGraph()
        return true
      } catch {
        this.loadPromise = null
        return false
      }
    })()
    return this.loadPromise
  }

  private async loadBuffer(name: 'noche' | 'medianoche'): Promise<AudioBuffer> {
    const context = this.context
    if (!context) throw new Error('Audio is unavailable')
    let lastError: unknown
    for (const url of audioUrls(name)) {
      try {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`Unable to load ${url}`)
        const bytes = await response.arrayBuffer()
        return await context.decodeAudioData(bytes)
      } catch (error) {
        lastError = error
      }
    }
    throw lastError ?? new Error(`Unable to decode ${name}`)
  }

  private createGraph(): void {
    const context = this.context
    if (!context) return
    this.musicMaster = context.createGain()
    this.bellMaster = context.createGain()
    this.duckGain = context.createGain()
    this.loopGain = context.createGain()
    this.codaGain = context.createGain()
    this.loopGain.gain.value = 1
    this.codaGain.gain.value = 0
    this.duckGain.gain.value = 1
    this.musicMaster.gain.value = this.settings.musicEnabled
      ? this.settings.musicVolume * 1.3
      : 0
    this.bellMaster.gain.value = this.settings.bellEnabled ? this.settings.bellVolume : 0
    this.loopGain.connect(this.duckGain)
    this.codaGain.connect(this.duckGain)
    this.duckGain.connect(this.musicMaster)
    this.musicMaster.connect(context.destination)
    this.bellMaster.connect(context.destination)
  }

  private startLoop(): void {
    const context = this.context
    const buffer = this.buffers.loop
    if (!context || !buffer || !this.loopGain || this.loopSource) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.connect(this.loopGain)
    this.loopGain.gain.setValueAtTime(0.0001, context.currentTime)
    this.loopGain.gain.exponentialRampToValueAtTime(1, context.currentTime + 1.8)
    source.start()
    this.loopSource = source
  }

  private startCoda(when: number, offset: number): void {
    const context = this.context
    const buffer = this.buffers.coda
    if (!context || !buffer || !this.codaGain) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(this.codaGain)
    this.codaGain.gain.cancelScheduledValues(context.currentTime)
    this.codaGain.gain.setValueAtTime(0.0001, context.currentTime)
    this.codaGain.gain.exponentialRampToValueAtTime(1, Math.max(context.currentTime + 1.4, when + 1.4))
    if (when + buffer.duration - offset < context.currentTime + 0.1) return
    source.start(when, offset)
    this.codaSources.add(source)
    source.addEventListener('ended', () => {
      this.codaSources.delete(source)
      if (this.loopGain && context.currentTime > when + 2) {
        this.loopGain.gain.cancelScheduledValues(context.currentTime)
        this.loopGain.gain.setTargetAtTime(1, context.currentTime, 1.1)
      }
    })
  }

  private playCue(when: number, index: number): void {
    const context = this.context
    if (!context || !this.bellMaster) return
    // D-major pentatonic harp harmonics. The pitches, soft attack and low-pass
    // filter are chosen to sit inside the guitar/piano loop instead of cutting
    // through it like a bronze clock strike.
    const pitches = [293.66, 329.63, 369.99, 440, 493.88, 587.33]
    const fundamental = pitches[index % pitches.length]
    this.softTone(when, fundamental, 0.095, 0.92)
    this.softTone(when + 0.008, fundamental * 2, 0.025, 0.58)
  }

  private playMidnightChord(when: number): void {
    const notes = [146.83, 220, 293.66, 369.99, 440]
    notes.forEach((note, index) => {
      this.softTone(when + index * 0.025, note, 0.06 - index * 0.004, 2.7)
    })
  }

  private softTone(
    when: number,
    frequency: number,
    peak: number,
    duration: number,
  ): void {
    const context = this.context
    if (!context || !this.bellMaster) return
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const filter = context.createBiquadFilter()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    filter.type = 'lowpass'
    filter.frequency.value = 1_450
    filter.Q.value = 0.25
    gain.gain.setValueAtTime(0.0001, when)
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration)
    oscillator.connect(filter).connect(gain).connect(this.bellMaster)
    oscillator.start(when)
    oscillator.stop(when + duration + 0.05)
  }

  private getContext(): AudioContext | null {
    if (this.context) return this.context
    try {
      this.context = new AudioContext({ latencyHint: 'playback' })
    } catch {
      this.context = null
    }
    return this.context
  }
}
