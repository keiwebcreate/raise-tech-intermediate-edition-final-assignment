import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { canPlayVideo, VIDEO_SKIP_REASON } from '../../fixtures/videos.ts'
import { TARGET_PAGES } from './pages.ts'

// アクセシビリティ（講義と同じ。@axe-core/playwright で WCAG 2.1 AA を確かめる）。
// 違反があれば、どの決まりの・どの部品かを失敗の文に出す（直す前にユーザーと相談する）
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

// モーダルが開く途中の薄い状態や、押したあとの波紋が残ったまま調べると、色を取り違える。
// 画面の動きが終わるのを待つ（くり返し続く動き＝読み込みの丸などは待たない）
async function waitForMotion(page: Page) {
  await expect(page.locator('.v-ripple__animation')).toHaveCount(0)
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => null)),
    ),
  )
}

test.describe('アクセシビリティ（WCAG 2.1 AA）', () => {
  for (const target of TARGET_PAGES) {
    test(`${target.name}の画面に違反がない`, async ({ page }) => {
      test.skip(target.video === true && !(await canPlayVideo(page)), VIDEO_SKIP_REASON)
      await target.open(page)
      await waitForMotion(page)

      const results = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze()

      const summary = results.violations.map(
        (v) =>
          `${v.id}（${v.impact}）${v.help}：${v.nodes.map((n) => n.target.join(' ')).join(' / ')}`,
      )
      expect(summary, `${target.name}の違反`).toEqual([])
    })
  }
})
