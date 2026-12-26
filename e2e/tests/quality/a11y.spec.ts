import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { TARGET_PAGES } from './pages.ts'

// アクセシビリティ（講義と同じ。@axe-core/playwright で WCAG 2.1 AA を確かめる）。
// 違反があれば、どの決まりの・どの部品かを失敗の文に出す（直す前にユーザーと相談する）
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

test.describe('アクセシビリティ（WCAG 2.1 AA）', () => {
  for (const target of TARGET_PAGES) {
    test(`${target.name}の画面に違反がない`, async ({ page }) => {
      await target.open(page)

      const results = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze()

      const summary = results.violations.map(
        (v) =>
          `${v.id}（${v.impact}）${v.help}：${v.nodes.map((n) => n.target.join(' ')).join(' / ')}`,
      )
      expect(summary, `${target.name}の違反`).toEqual([])
    })
  }
})
