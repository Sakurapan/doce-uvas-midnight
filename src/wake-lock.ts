interface WakeLockSentinelLike extends EventTarget {
  released: boolean
  release(): Promise<void>
}

interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>
}

export class ScreenWakeLock {
  private sentinel: WakeLockSentinelLike | null = null
  private wanted = false

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.wanted) void this.acquire()
    })
  }

  async setWanted(wanted: boolean): Promise<void> {
    if (this.wanted === wanted) return
    this.wanted = wanted
    if (wanted) {
      await this.acquire()
    } else {
      await this.release()
    }
  }

  private async acquire(): Promise<void> {
    if (this.sentinel || !this.wanted || document.visibilityState !== 'visible') return
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock
    if (!wakeLock) return

    try {
      const sentinel = await wakeLock.request('screen')
      if (!this.wanted) {
        await sentinel.release()
        return
      }
      this.sentinel = sentinel
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null
      })
    } catch {
      // Unsupported or denied wake locks are optional; timing still uses absolute time.
    }
  }

  private async release(): Promise<void> {
    const sentinel = this.sentinel
    this.sentinel = null
    if (!sentinel?.released) await sentinel?.release().catch(() => undefined)
  }
}
