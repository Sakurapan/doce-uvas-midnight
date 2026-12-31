import { expect, test, type Page } from '@playwright/test'

const SHANGHAI_NEW_YEAR = '2026-12-31T16:00:00.000Z'

function atOffset(millisecondsBeforeMidnight: number): Date {
  return new Date(new Date(SHANGHAI_NEW_YEAR).getTime() - millisecondsBeforeMidnight)
}

async function installClock(page: Page, time: Date): Promise<void> {
  await page.clock.install({ time })
  await page.clock.pauseAt(time)
}

test('auto-starts at 23:59:48 and completes twelve grapes before midnight', async ({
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
    await page.locator('.grape.is-active').click({ force: true })
    await expect(page.locator('.grape.is-eaten')).toHaveCount(index + 1)
  }

  // All twelve are eaten during 23:59:59, but celebration waits for midnight.
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'holding')
  await expect(page.locator('body')).toHaveAttribute('data-atmosphere', 'twilight')
  await expect(page.locator('#primary-value')).toHaveText('12/12')

  await page.clock.fastForward(1_000)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'complete')
  await expect(page.locator('body')).toHaveAttribute('data-atmosphere', 'midnight')
  await expect(page.locator('#primary-eyebrow')).toHaveText('Feliz año nuevo')
  await expect(page.locator('#primary-note')).toContainText('2027')
})

test('never catches up a missed second and ends honestly at midnight', async ({ page }) => {
  await installClock(page, atOffset(12_500))
  await page.goto('/')
  await page.clock.fastForward(2_500)

  // Slots 01 and 02 are already missed; only the currently lit slot 03 can count.
  await page.locator('.grape.is-active').click({ force: true })
  await expect(page.locator('.grape.is-eaten')).toHaveCount(1)
  await expect(page.locator('.grape.is-missed')).toHaveCount(2)
  await page.clock.fastForward(10_000)

  await expect(page.locator('body')).toHaveAttribute('data-phase', 'missed')
  await expect(page.locator('#primary-value')).toHaveText('1/12')
  await expect(page.locator('#primary-note')).toContainText('错过的 11 秒不补')
})

test('restores an in-progress real attempt after a reload', async ({ page }) => {
  await installClock(page, atOffset(12_000))
  await page.goto('/')
  await page.locator('.grape.is-active').click({ force: true })
  await expect(page.locator('.grape.is-eaten')).toHaveCount(1)

  await page.reload()
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')
  await expect(page.locator('.grape.is-eaten')).toHaveCount(1)
  await page.clock.fastForward(1_000)
  await expect(page.locator('.grape.is-active')).toHaveAttribute(
    'aria-label',
    /第 2 颗葡萄，现在/,
  )
})

test('keeps practice isolated, repeatable and clearly labelled', async ({ page }) => {
  await installClock(page, new Date('2026-12-31T02:00:00.000Z'))
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'waiting')

  await page.locator('#primary-action').click()
  await expect(page.locator('#stage-feedback')).toContainText('还没到 23:59:48')

  await page.locator('#practice-button').click()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'practice')
  await expect(page.locator('#practice-flag')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'armed')
  await page.clock.fastForward(3_000)
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'live')
  await expect(page.locator('body')).toHaveAttribute('data-atmosphere', 'paper')
  await page.locator('.grape.is-active').click({ force: true })

  await page.locator('#practice-button').click()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'real')
  await expect(page.locator('body')).toHaveAttribute('data-phase', 'waiting')
  await expect(page.locator('.grape.is-eaten')).toHaveCount(0)
})
