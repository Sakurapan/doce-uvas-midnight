const BELL_NOTES = [
  261.63,
  293.66,
  329.63,
  349.23,
  392,
  440,
  493.88,
  523.25,
  587.33,
  659.25,
  698.46,
  783.99,
]

export class SoundEngine {
  private context: AudioContext | null = null
  private enabled = false

  get isEnabled(): boolean {
    return this.enabled
  }

  get isAwake(): boolean {
    return this.context?.state === 'running'
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.enabled = enabled
    if (!enabled) {
      if (this.context?.state === 'running') await this.context.suspend()
      return
    }

    const context = this.getContext()
    if (context?.state === 'suspended') {
      try {
        await context.resume()
      } catch {
        // Browser autoplay rules require one gesture. A later pointer retries.
      }
    }
  }

  async unlock(): Promise<void> {
    if (!this.enabled) return
    const context = this.getContext()
    if (context?.state === 'suspended') await context.resume().catch(() => undefined)
  }

  ring(index: number): void {
    if (!this.enabled || !this.isAwake) return
    const frequency = BELL_NOTES[index % BELL_NOTES.length]
    this.strike(frequency, 1.35, 0.09)
    this.strike(frequency / 2, 1.05, 0.025)
  }

  midnight(): void {
    if (!this.enabled || !this.isAwake) return
    const chord = [130.81, 196, 261.63, 392, 523.25]
    chord.forEach((frequency, index) => {
      this.strike(frequency, 3.6 - index * 0.18, 0.052, index * 0.035)
    })
  }

  preview(): void {
    this.ring(0)
  }

  private getContext(): AudioContext | null {
    if (this.context) return this.context
    try {
      this.context = new AudioContext({ latencyHint: 'interactive' })
    } catch {
      this.context = null
    }
    return this.context
  }

  /**
   * A small inharmonic additive bell. Each partial decays at a different rate,
   * which gives every second a clear strike followed by a short natural tail.
   */
  private strike(
    fundamental: number,
    duration: number,
    volume: number,
    delay = 0,
  ): void {
    const context = this.getContext()
    if (!context) return
    const now = context.currentTime + delay
    const partials = [
      { ratio: 1, gain: 1, decay: 1 },
      { ratio: 2.01, gain: 0.48, decay: 0.72 },
      { ratio: 2.76, gain: 0.31, decay: 0.54 },
      { ratio: 4.07, gain: 0.17, decay: 0.36 },
      { ratio: 5.43, gain: 0.09, decay: 0.25 },
    ]

    for (const partial of partials) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(fundamental * partial.ratio, now)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(
        Math.max(0.0002, volume * partial.gain),
        now + 0.006,
      )
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + Math.max(0.12, duration * partial.decay),
      )
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(now)
      oscillator.stop(now + duration * partial.decay + 0.04)
    }
  }
}
