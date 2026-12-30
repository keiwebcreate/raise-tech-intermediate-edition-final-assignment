import { expect, type Page } from '@playwright/test'

import { openFromMenu } from './profile.ts'
import { PASSWORD } from './user.ts'

// 退会（S-16。authentication.md 4.5）。退会するのは、そのテストの中で新規登録した人だけにする

export const UNREACHED_MESSAGE =
  '通信に失敗しました。すでに退会できている場合があります。ページを読み込み直して、ログイン画面が出たら退会できています'

export const withdrawButton = (page: Page) => page.locator('[data-test="withdraw"]')
export const reloadButton = (page: Page) => page.locator('[data-test="reload-page"]')
export const passwordField = (page: Page) => page.getByLabel('パスワード', { exact: true })

// 画面にも確認にも「退会する」があるので、確認の中に絞る
export const withdrawConfirmation = (page: Page) =>
  page.getByRole('dialog', { name: '確認', exact: true })

export const deletionSection = (
  page: Page,
  name: 'deleted-data' | 'deleted-groups' | 'canceled-events' | 'canceled-applications',
) => page.locator(`[data-test="${name}"]`)

// 「戻る」を確かめられるように、設定の画面のリンクから、アプリの中で移る
export async function openAccountDeletion(page: Page) {
  await openFromMenu(page, '設定')
  await page.locator('[data-test="account-deletion-link"]').click()
  await expect(page).toHaveURL('/settings/account')
  await expect(withdrawButton(page)).toBeVisible()
}

// パスワードを入れて、確認を開くところまで（まだ送らない）
export async function openWithdrawConfirm(page: Page, password = PASSWORD) {
  await passwordField(page).fill(password)
  await withdrawButton(page).click()
  await expect(withdrawConfirmation(page)).toContainText('本当に退会しますか？ 元には戻せません')
}

export async function confirmWithdraw(page: Page) {
  await withdrawConfirmation(page).getByRole('button', { name: '退会する', exact: true }).click()
}

// 退会して、ログイン画面の「退会しました」まで進む
export async function withdrawAccount(page: Page) {
  await openWithdrawConfirm(page)
  await confirmWithdraw(page)
  await expect(page).toHaveURL('/login')
  await expect(page.locator('[data-test="withdrawn"]')).toHaveText('退会しました')
}

// 退会の要求を送った回数と返事の番号を数える。要求を送る前に付ける
export function watchWithdrawRequests(page: Page) {
  const seen = { sent: 0, statuses: [] as number[] }
  const isWithdraw = (method: string, url: string) =>
    method === 'POST' && new URL(url).pathname === '/api/auth/withdraw'
  page.on('request', (request) => {
    if (isWithdraw(request.method(), request.url())) seen.sent += 1
  })
  page.on('response', (response) => {
    if (isWithdraw(response.request().method(), response.url()))
      seen.statuses.push(response.status())
  })
  return seen
}
