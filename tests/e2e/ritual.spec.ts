import { expect, test, type Page } from '@playwright/test'

const SHANGHAI_NEW_YEAR = '2026-12-31T16:00:00.000Z'

function atOffset(millisecondsBeforeMidnight: number): Date {
  return new Date(new Date(SHANGHAI_NEW_YEAR).getTime() - millisecondsBeforeMidnight)
}

async function installClock(page: Page, time: Date): Promise<void> {
  // Install safely in the past and then pause at the exact scenario time. This
  // stays stable even when a busy CI worker takes a moment between the calls.
  await page.clock.install({ time: new Date(time.getTime() - 10_000) })
  await page.clock.pauseAt(time)
}

test('a silent 12-second sequence advances on its own and rings each second', async ({
  page,
}) => {
  await installClock(page, atOffset(14_000))
  await page.goto('/')

  await expect(page.locator('body')).toHaveAttribute('data-phase', 'armed')
  await page.clock.fastForward(2_010)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')
  await expect(page.locator('body')).toHaveAttribute('data-atmosphere', 'twilight')

  for (let index = 0; index < 12; index += 1) {
    if (index > 0) await page.clock.fastForward(1_000)
    await expect(page.locator('.grape.is-active')).toHaveCount(1)
    await expect(page.locator('.grape.is-active')).toHaveAttribute(
      'aria-label',
      new RegExp(`第 ${index + 1} 颗葡萄，现在`),
    )
    await expect(page.locator('#stage')).toHaveAttribute('data-toll', String(index + 1))
    await expect(page.locator('#primary-eyebrow')).toContainText(`第 ${String(index + 1).padStart(2, '0')} 个愿望`)
  }

  // No clicks happen anywhere in this test. The final bell opens at midnight.
  await expect(page.locator('.grape.is-eaten')).toHaveCount(11)
  await page.clock.fastForward(1_000)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'complete')
  await expect(page.locator('body')).toHaveAttribute('data-atmosphere', 'midnight')
  await expect(page.locator('#stage')).toHaveAttribute('data-toll', 'midnight')
  await expect(page.locator('#primary-value')).toHaveText('零点快乐')
  await expect(page.locator('.grape.is-eaten')).toHaveCount(12)
})

test('writing wishes happens before midnight and survives a reload', async ({ page }) => {
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')

  await expect(page.locator('#wish-count')).toHaveText('0/12')
  await page.locator('#wishes-button').click()
  await expect(page.locator('#wish-dialog')).toBeVisible()
  await page.locator('#wish-0').fill('家人平安健康')
  await page.locator('#wish-1').fill('所爱之人常伴左右')
  await expect(page.locator('#wish-editor-count')).toHaveText('已写 2 / 12')
  await page.locator('#wish-save').click()

  await expect(page.locator('#wish-dialog')).not.toBeVisible()
  await expect(page.locator('#wish-count')).toHaveText('2/12')
  await expect(page.locator('#wishes-cta-label')).toHaveText('继续写愿望 · 2/12')

  await page.reload()
  await expect(page.locator('#wish-count')).toHaveText('2/12')
  await page.locator('#wishes-button').click()
  await expect(page.locator('#wish-0')).toHaveValue('家人平安健康')
  await expect(page.locator('#wish-1')).toHaveValue('所爱之人常伴左右')
})

test('practice shows saved wishes automatically without accepting any clicks', async ({
  page,
}) => {
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')
  await page.locator('#wishes-button').click()
  await page.locator('#wish-0').fill('愿新的一年平安顺遂')
  await page.locator('#wish-1').fill('愿每件小事都有回音')
  await page.locator('#wish-save').click()

  await page.locator('#practice-button').click()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'practice')
  await expect(page.locator('#practice-flag')).toBeVisible()
  await page.clock.fastForward(3_010)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')
  await expect(page.locator('body')).toHaveAttribute('data-atmosphere', 'paper')
  await expect(page.locator('#primary-value')).toHaveText('愿新的一年平安顺遂')
  await expect(page.locator('#stage')).toHaveAttribute('data-toll', '1')

  await page.clock.fastForward(1_000)
  await expect(page.locator('#primary-value')).toHaveText('愿每件小事都有回音')
  await page.locator('#practice-button').click()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'real')
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'waiting')
})

test('opening late joins the current second and never creates a missed result', async ({
  page,
}) => {
  await installClock(page, atOffset(7_500))
  await page.goto('/')

  // Four complete seconds have passed; the fifth is active immediately.
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')
  await expect(page.locator('.grape.is-eaten')).toHaveCount(4)
  await expect(page.locator('.grape.is-active')).toHaveAttribute(
    'aria-label',
    /第 5 颗葡萄，现在/,
  )
  await expect(page.locator('#stage')).toHaveAttribute('data-toll', '5')

  await page.clock.fastForward(7_500)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'complete')
  await expect(page.locator('.grape.is-eaten')).toHaveCount(12)
  await expect(page.locator('#grape-ring button')).toHaveCount(0)
})

test('sound is enabled by default and the first touch wakes the bell engine', async ({
  page,
}) => {
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')

  await expect(page.locator('#sound-button')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#sound-label')).toContainText(/轻触启用钟声|钟声 开/)
  await page.locator('#sound-button').click()
  await expect(page.locator('#sound-label')).toHaveText('钟声 开')
  await page.locator('#sound-button').click()
  await expect(page.locator('#sound-label')).toHaveText('钟声 关')
  await expect(page.locator('#sound-button')).toHaveAttribute('aria-pressed', 'false')
})

test('compact phone viewports keep the full ritual and controls inside the screen', async ({
  page,
}) => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    const layout = await page.evaluate(() => {
      const cta = document.getElementById('wishes-cta')?.getBoundingClientRect()
      const dial = document.getElementById('dial')?.getBoundingClientRect()
      return {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth,
        innerHeight,
        ctaBottom: cta?.bottom ?? Infinity,
        dialLeft: dial?.left ?? -1,
        dialRight: dial?.right ?? Infinity,
      }
    })
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth)
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.innerHeight)
    expect(layout.ctaBottom).toBeLessThanOrEqual(layout.innerHeight)
    expect(layout.dialLeft).toBeGreaterThanOrEqual(0)
    expect(layout.dialRight).toBeLessThanOrEqual(layout.innerWidth)
  }
})
