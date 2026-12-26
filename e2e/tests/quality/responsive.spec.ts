import { expect, test } from '@playwright/test'
import { TARGET_PAGES } from './pages.ts'

// 横幅 320px でも横にはみ出さない（要件 N-01）
test.describe('横幅 320px（N-01）', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  for (const target of TARGET_PAGES) {
    test(`${target.name}の画面が横にはみ出さない`, async ({ page }) => {
      await target.open(page)

      // ページ全体の幅（scrollWidth）が、見えている幅（clientWidth）より広ければ、横にスクロールできてしまう
      const widths = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }))
      expect(widths.scroll, `${target.name}：ページの幅 ${widths.scroll}px`).toBeLessThanOrEqual(
        widths.client,
      )
    })
  }
})
