import { expect, type Locator, type Page } from '@playwright/test'

// 同じ本文が並ぶため、リポストした人のリンクの有無で元の投稿と分ける。
export const originalPost = (page: Page, text: string) =>
  page
    .locator('article')
    .filter({ hasText: text, hasNot: page.locator('[data-test="reposted-by"]') })

export const repostRow = (page: Page, text: string) =>
  page.locator('article').filter({ hasText: text, has: page.locator('[data-test="reposted-by"]') })

export const repostButton = (row: Locator) =>
  row.getByRole('button', { name: 'リポスト', exact: true })
export const repostCount = (row: Locator) => row.locator('[data-test="repost-count"]')
export const repostedUsers = (page: Page) =>
  page.getByRole('dialog', { name: 'リポストしたユーザー', exact: true })

export async function pressRepost(page: Page, row: Locator, method: 'PUT' | 'DELETE' = 'PUT') {
  const reply = page.waitForResponse(
    (response) => response.url().endsWith('/repost') && response.request().method() === method,
  )
  await repostButton(row).click()
  expect((await reply).status()).toBe(200)
}

export async function expectRepost(row: Locator, on: boolean, count: number) {
  const button = repostButton(row)
  await expect(button).toHaveAttribute('aria-pressed', String(on))
  // 色は、実際にブラウザが描く値でも確かめる。
  if (on) await expect(button).toHaveCSS('color', 'rgb(47, 125, 91)')
  else await expect(button).toHaveCSS('color', 'rgba(31, 36, 48, 0.72)')
  if (count === 0) await expect(repostCount(row)).toHaveCount(0)
  else await expect(repostCount(row)).toHaveText(String(count))
}
