export class SoundEngine {
  private context: AudioContext | null = null
  private enabled = false

  get isEnabled(): boolean {
    return this.enabled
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
        // A later pointer gesture will retry. Visual feedback never depends on audio.
      }
    }
  }

  async unlock(): Promise<void> {
    if (!this.enabled) return
    const context = this.getContext()
    if (context?.state === 'suspended') await context.resume().catch(() => undefined)
  }

  tick(index: number): void {
    if (!this.enabled) return
    const lift = 1 + (index % 3) * 0.035
    this.tone(520 * lift, 0.036, 'sine', 0.025)
    this.tone(1_060 * lift, 0.024, 'triangle', 0.008)
  }

  chomp(index: number): void {
    if (!this.enabled) return
    const context = this.getContext()
    if (!context) return

    const duration = 0.095
    const frames = Math.floor(context.sampleRate * duration)
    const buffer = context.createBuffer(1, frames, context.sampleRate)
    const data = buffer.getChannelData(0)
    for (let frame = 0; frame < frames; frame += 1) {
      const progress = frame / frames
      const envelope = Math.pow(1 - progress, 2.8)
      data[frame] = (Math.random() * 2 - 1) * envelope
    }

    const noise = context.createBufferSource()
    noise.buffer = buffer
    const filter = context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 880 + (index % 4) * 110
    filter.Q.value = 1.1
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.085, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration)
    noise.connect(filter).connect(gain).connect(context.destination)
    noise.start()

    this.tone(138 - index * 2.6, 0.085, 'sine', 0.05)
  }

  reject(): void {
    if (!this.enabled) return
    this.tone(118, 0.06, 'sine', 0.028)
  }

  celebrate(): void {
    if (!this.enabled) return
    const notes = [261.63, 329.63, 392, 523.25, 659.25]
    notes.forEach((note, index) => {
      this.tone(note, 2.6, index < 2 ? 'sine' : 'triangle', 0.038, index * 0.055)
      this.tone(note / 2, 3.2, 'sine', 0.018, index * 0.045)
    })
    window.setTimeout(() => this.tone(1_046.5, 1.8, 'sine', 0.02), 260)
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

  private tone(
    frequency: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const context = this.getContext()
    if (!context) return
    const startsAt = context.currentTime + delay
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, startsAt)
    gain.gain.setValueAtTime(0.0001, startsAt)
    gain.gain.exponentialRampToValueAtTime(volume, startsAt + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, startsAt + duration)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(startsAt)
    oscillator.stop(startsAt + duration + 0.04)
  }
}
