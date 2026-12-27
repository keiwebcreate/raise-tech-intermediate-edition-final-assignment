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

export const replyInput = (page: Page) => page.getByRole('textbox', { name: '返信', exact: true })

// コメント（か返信）の「返信」を押して書く。target は、返信先の本文
export async function writeReply(page: Page, target: string, text: string) {
  await commentBox(page, target).getByRole('button', { name: /^返信/ }).click()
  await replyInput(page).fill(text)
  await page.getByRole('button', { name: '返信する', exact: true }).click()
  await expect(commentBox(page, text)).toBeVisible()
}
