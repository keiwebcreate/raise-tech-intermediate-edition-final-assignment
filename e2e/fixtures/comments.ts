import { expect, type Page } from '@playwright/test'

// DB はほかのテストと共用なので、本文でコメントを探し、その中のボタンだけを押す
export const commentBox = (page: Page, text: string) =>
  page.getByRole('group').filter({ hasText: text })

export const commentInput = (page: Page) =>
  page.getByRole('textbox', { name: 'コメント', exact: true })

// 投稿の詳細で書く
export async function writeComment(page: Page, text: string) {
  await commentInput(page).fill(text)
  await page.getByRole('button', { name: 'コメントする', exact: true }).click()
  await expect(commentBox(page, text)).toBeVisible()
}
