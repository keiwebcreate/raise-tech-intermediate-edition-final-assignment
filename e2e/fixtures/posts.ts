import { expect, type Page } from '@playwright/test'

// DB は消さず、ほかのテストの投稿も並ぶので、本文は毎回違う言葉にする
export function newText(prefix = 'E2E の投稿') {
  return `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
}

export const postCard = (page: Page, text: string) =>
  page.locator('article').filter({ hasText: text })

// 投稿のモーダル（M-01）。「投稿する」は画面に何個も出るので、この中に絞って探す
export const composeDialog = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: '本文' }) })

// 本を選ぶモーダル（M-07）
export const bookPicker = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '本を選ぶ' }) })

// 投稿の入力欄に付けた本
export const attachedBook = (page: Page) =>
  composeDialog(page).locator('[data-test="attached-book"]')

// パソコン・タブレットは左のメニュー、スマホは右下の丸いボタン
export async function openCompose(page: Page) {
  await page.locator('[data-test="compose"], [data-test="compose-fab"]').click()
  await expect(composeDialog(page)).toBeVisible()
}

export async function writePost(page: Page, text: string) {
  await openCompose(page)
  const dialog = composeDialog(page)
  await dialog.getByRole('textbox', { name: '本文' }).fill(text)
  await dialog.getByRole('button', { name: '投稿する' }).click()
  await expect(dialog).toBeHidden()
  await expect(postCard(page, text)).toBeVisible()
}

// 本文を押して詳細へ移る。返すのは詳細の URL（パス）
export async function openPost(page: Page, text: string) {
  await postCard(page, text).locator('[data-test="content"]').click()
  await expect(page).toHaveURL(/\/posts\/\d+$/)
  await expect(page.getByRole('heading', { name: '投稿', exact: true })).toBeVisible()
  await expect(postCard(page, text)).toBeVisible()
  return new URL(page.url()).pathname
}

export async function openMenu(page: Page, text: string, item: '編集' | '削除') {
  await postCard(page, text).getByRole('button', { name: '投稿のメニュー' }).click()
  await page.locator(`[data-test="${item === '編集' ? 'edit' : 'delete'}"]`).click()
}

export async function deletePost(page: Page, text: string) {
  await openMenu(page, text, '削除')
  await page.getByRole('button', { name: '削除する' }).click()
  await expect(page.getByText('投稿を削除しました')).toBeVisible()
}
