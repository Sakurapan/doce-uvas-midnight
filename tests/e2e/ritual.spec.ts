import { expect, test, type Page } from '@playwright/test'

const SHANGHAI_NEW_YEAR = '2026-12-31T16:00:00.000Z'

function atOffset(millisecondsBeforeMidnight: number): Date {
  return new Date(new Date(SHANGHAI_NEW_YEAR).getTime() - millisecondsBeforeMidnight)
}

async function mockAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class Param {
      value = 1
      cancelScheduledValues() {}
      setTargetAtTime() {}
      setValueAtTime() {}
      exponentialRampToValueAtTime() {}
    }
    class Node {
      gain = new Param()
      connect<T>(target: T): T {
        return target
      }
    }
    class Source extends Node {
      buffer: { duration: number } | null = null
      loop = false
      playbackRate = new Param()
      start() {}
      stop() {}
      addEventListener() {}
    }
    class Oscillator extends Node {
      frequency = new Param()
      type = 'sine'
      start() {}
      stop() {}
    }
    class Filter extends Node {
      frequency = new Param()
      Q = new Param()
      type = 'lowpass'
    }
    class FakeAudioContext {
      state = 'suspended'
      currentTime = 0
      sampleRate = 48_000
      destination = new Node()
      async resume() {
        this.state = 'running'
      }
      async decodeAudioData() {
        return { duration: 96 }
      }
      createGain() {
        return new Node()
      }
      createBufferSource() {
        return new Source()
      }
      createOscillator() {
        return new Oscillator()
      }
      createBiquadFilter() {
        return new Filter()
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext, configurable: true })
  })
}

async function installClock(page: Page, time: Date): Promise<void> {
  await page.clock.install({ time: new Date(time.getTime() - 10_000) })
  await page.clock.pauseAt(time)
}

async function enterRitual(page: Page): Promise<void> {
  await page.locator('#enter-button').click()
  await expect(page.locator('#enter-label')).toContainText('已就绪')
  await page.clock.fastForward(300)
  await expect(page.locator('body')).toHaveAttribute('data-entered', 'true')
  await expect(page.locator('body')).toHaveAttribute('data-audio-ready', 'true')
}

test('the cinematic cover gates audio until one deliberate touch', async ({ page }) => {
  await mockAudio(page)
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')

  await expect(page.locator('#entry-cover')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-entered', 'false')
  await expect(page.locator('#enter-note')).toHaveText('原创吉他钢琴纯音乐 · 柔和的秒针泛音')
  await enterRitual(page)

  await expect(page.locator('#entry-cover')).toHaveCSS('visibility', 'hidden')
  await expect(page.locator('#sound-button')).toBeVisible()
  await expect(page.locator('#sound-label')).toHaveText('音乐 · 秒针')
})

test('wishes are written before midnight and survive a reload', async ({ page }) => {
  await mockAudio(page)
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')
  await enterRitual(page)

  await page.locator('#wishes-button').click()
  await expect(page.locator('#wish-dialog')).toBeVisible()
  await page.locator('#wish-0').fill('家人平安健康')
  await page.locator('#wish-1').fill('所爱之人常伴左右')
  await page.locator('#wish-save').click()
  await expect(page.locator('#wish-count')).toHaveText('2/12')

  await page.reload()
  await enterRitual(page)
  await expect(page.locator('#wish-count')).toHaveText('2/12')
  await page.locator('#wishes-button').click()
  await expect(page.locator('#wish-0')).toHaveValue('家人平安健康')
})

test('twelve automatic bells advance without clicks and stop at midnight', async ({ page }) => {
  await mockAudio(page)
  await installClock(page, atOffset(14_000))
  await page.goto('/')
  await enterRitual(page)

  await expect(page.locator('body')).toHaveAttribute('data-phase', 'armed')
  await page.clock.fastForward(2_010)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')

  for (let index = 0; index < 12; index += 1) {
    if (index > 0) await page.clock.fastForward(1_000)
    await expect(page.locator('#app')).toHaveAttribute('data-toll', String(index + 1))
    await expect(page.locator('#wish-display')).toBeVisible()
    await expect(page.locator('.timeline .is-active')).toHaveCount(1)
  }

  await expect(page.locator('.timeline .is-eaten')).toHaveCount(11)
  await page.clock.fastForward(1_000)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'complete')
  await expect(page.locator('#app')).toHaveAttribute('data-toll', 'midnight')
  await expect(page.locator('#primary-value')).toHaveText('2027')
  await expect(page.locator('#wish-display')).toHaveText('零点快乐')
  await expect(page.locator('.timeline .is-eaten')).toHaveCount(12)
})

test('practice uses saved wishes and needs no interaction during the twelve seconds', async ({ page }) => {
  await mockAudio(page)
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')
  await enterRitual(page)
  await page.locator('#wishes-button').click()
  await page.locator('#wish-0').fill('愿新的一年平安顺遂')
  await page.locator('#wish-1').fill('愿每件小事都有回音')
  await page.locator('#wish-save').click()

  await page.locator('#practice-button').click()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'practice')
  await page.clock.fastForward(3_010)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')
  await expect(page.locator('#wish-display')).toHaveText('愿新的一年平安顺遂')
  await page.clock.fastForward(1_000)
  await expect(page.locator('#wish-display')).toHaveText('愿每件小事都有回音')
  await page.locator('#practice-button').click()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'real')
})

test('opening during the bells joins the current second without a cover', async ({ page }) => {
  await installClock(page, atOffset(7_500))
  await page.goto('/')

  await expect(page.locator('body')).toHaveAttribute('data-entered', 'true')
  await expect(page.locator('#entry-cover')).toHaveCSS('visibility', 'hidden')
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')
  await expect(page.locator('.timeline .is-eaten')).toHaveCount(4)
  await expect(page.locator('.timeline .is-active')).toHaveCount(1)
  await page.clock.fastForward(7_500)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'complete')
})

test('music and bells can be controlled independently and persist', async ({ page }) => {
  await mockAudio(page)
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')
  await enterRitual(page)
  await page.locator('#sound-button').click()
  await expect(page.locator('#audio-dialog')).toBeVisible()
  await expect(page.locator('#music-toggle')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#music-toggle').click()
  await expect(page.locator('#music-toggle')).toHaveAttribute('aria-pressed', 'false')
  await page.locator('#bell-toggle').click()
  await expect(page.locator('#bell-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('#sound-label')).toHaveText('静音')
  await page.locator('#music-volume').fill('62')
  await page.reload()
  await enterRitual(page)
  await page.locator('#sound-button').click()
  await expect(page.locator('#music-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('#music-volume')).toHaveValue('62')
})

test('all local audio formats are present and cacheable', async ({ request }) => {
  for (const file of ['noche.ogg', 'noche.mp3', 'medianoche.ogg', 'medianoche.mp3']) {
    const response = await request.get(`/audio/${file}`)
    expect(response.ok(), file).toBe(true)
    expect((await response.body()).byteLength, file).toBeGreaterThan(15_000)
  }
})

test('entry and compact phone layouts stay inside each viewport', async ({ page }) => {
  await mockAudio(page)
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    let layout: Record<string, number> = await page.evaluate(() => {
      const button = document.getElementById('enter-button')?.getBoundingClientRect()
      return {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth,
        innerHeight,
        buttonBottom: button?.bottom ?? Infinity,
      }
    })
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth)
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.innerHeight)
    expect(layout.buttonBottom).toBeLessThanOrEqual(layout.innerHeight)

    await enterRitual(page)
    layout = await page.evaluate(() => {
      const dock = document.querySelector('.bottom-dock')?.getBoundingClientRect()
      const time = document.querySelector('.time-block')?.getBoundingClientRect()
      return {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth,
        innerHeight,
        dockBottom: dock?.bottom ?? Infinity,
        timeLeft: time?.left ?? -1,
        timeRight: time?.right ?? Infinity,
      }
    })
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth)
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.innerHeight)
    expect(layout.dockBottom).toBeLessThanOrEqual(layout.innerHeight)
    expect(layout.timeLeft).toBeGreaterThanOrEqual(0)
    expect(layout.timeRight).toBeLessThanOrEqual(layout.innerWidth)
  }
})
