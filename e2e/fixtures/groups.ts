import { expect, type Locator, type Page } from '@playwright/test'

import { openEvent } from './events.ts'
import { composeDialog, openCompose } from './posts.ts'
import { isMobileWidth } from './screen.ts'

// DB は消さず、ほかのテストのグループも並ぶので、名前は毎回違う言葉を頭に付ける
export const newWord = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

// はみ出しを確かめるための、50文字の英字の名前（頭の言葉で探せる）
export const longGroupName = () =>
  `${newWord()}${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(2)}`.slice(0, 50)

export const createDialog = (page: Page) => page.getByRole('dialog', { name: 'グループを作る' })

export type NewGroup = { name: string; description?: string; policy?: 'open' | 'approval' }

// モーダルを開いて入力する（「作る」は押さない）
export async function fillGroup(page: Page, { name, description, policy = 'open' }: NewGroup) {
  await page.locator('[data-test="create-group"]').click()
  const dialog = createDialog(page)
  await dialog.getByRole('textbox', { name: 'グループ名', exact: true }).fill(name)
  if (description) {
    await dialog.getByRole('textbox', { name: '説明', exact: true }).fill(description)
  }
  await dialog.locator(`input[name="joinPolicy"][value="${policy}"]`).check()
}

// 画面から作って、グループのページまで進む。返すのはページの URL（パス）と ID
export async function createGroup(page: Page, group: NewGroup) {
  await page.goto('/groups')
  await fillGroup(page, group)
  await createDialog(page).getByRole('button', { name: '作る', exact: true }).click()
  await expect(page).toHaveURL(/\/groups\/\d+$/)
  await expect(page.locator('[data-test="group-name"]')).toHaveText(group.name)
  const path = new URL(page.url()).pathname
  return { path, id: Number(path.split('/').pop()) }
}

export const groupAction = (page: Page) => page.locator('[data-test="group-action"]')
export const memberRows = (page: Page) => page.locator('[data-test="member"]')
export const requestRows = (page: Page) => page.locator('[data-test="request"]')
export const groupCard = (page: Page, name: string) =>
  page.locator('[data-test="group-card"]').filter({ hasText: name })

// 「探す」を、言葉で絞った形で出す（画面の欄に打つ）
export async function searchGroups(page: Page, words: string) {
  await page.goto('/groups?tab=explore')
  await page.getByRole('textbox', { name: 'グループ名で探す' }).fill(words)
  await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(words)}`))
}

// 立場のボタンを押して、サーバーの返事を確かめる（直後に読み直しても、結果が変わらないように）
export async function pressGroupAction(page: Page, label: '参加する' | '参加を申請する') {
  await pressAndWait(page, 'PUT', label)
}

export async function withdraw(page: Page) {
  await pressAndWait(page, 'DELETE', '申請を取り下げる')
}

async function pressAndWait(page: Page, method: 'PUT' | 'DELETE', label: string) {
  await expect(groupAction(page)).toHaveText(label)
  const reply = page.waitForResponse(
    (response) => response.url().endsWith('/membership') && response.request().method() === method,
  )
  await groupAction(page).click()
  expect((await reply).status()).toBe(200)
}

// 退会は確認がある。「退会する」は画面に2つ出るので、確認の中に絞る
export async function leave(page: Page, name: string) {
  await expect(groupAction(page)).toHaveText('退会する')
  await groupAction(page).click()
  const confirmation = page.getByRole('dialog', { name: '確認', exact: true })
  await expect(confirmation).toContainText(`『${name}』を退会しますか？`)
  await confirmation.getByRole('button', { name: '退会する', exact: true }).click()
  await expect(page.getByText('グループを退会しました', { exact: true })).toBeVisible()
}

// このグループのメンバーの一覧の API を、呼んだ回数を数える。ページを開く前に付ける
export function countMemberRequests(page: Page, id: number) {
  const count = { value: 0 }
  page.on('request', (request) => {
    if (request.method() !== 'GET') return
    if (new URL(request.url()).pathname === `/api/groups/${id}/members`) count.value += 1
  })
  return count
}

// ホームの上の欄と M-01 は同時に出る。呼ぶ側が指定したフォームの中だけで選ぶ。
export async function choosePostPlace(page: Page, form: Locator, name: string) {
  const control = form.getByRole('combobox', { name: '出す場所', exact: true })
  await control.press('ArrowDown')
  await expect(control).toHaveAttribute('aria-expanded', 'true')
  const menuId = await control.getAttribute('aria-controls')
  expect(menuId).toBeTruthy()
  const option = page.locator(`[id="${menuId}"]`).getByRole('option').filter({ hasText: name })
  await expect(option).toHaveCount(1)
  await option.click()
  await expect(control).toHaveAttribute('aria-expanded', 'false')
  await expect(form.locator('.v-select__selection')).toContainText(name)
}

// グループの投稿は「すべて」に足されないので、writePost の一覧確認を使わない。
export async function writeGroupPost(page: Page, name: string, text: string) {
  await openCompose(page)
  const dialog = composeDialog(page)
  await choosePostPlace(page, dialog, name)
  await dialog.getByRole('textbox', { name: '本文', exact: true }).fill(text)
  const reply = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/posts' && response.request().method() === 'POST',
  )
  await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
  const response = await reply
  expect(response.status()).toBe(201)
  const saved: { id: number; content: string; group: { id: number; name: string } } =
    await response.json()
  expect(saved.content).toBe(text)
  expect(saved.group.name).toBe(name)
  await expect(dialog).toBeHidden()
  await expect(page.getByText(`${name}に投稿しました`, { exact: true })).toBeVisible()
  return saved
}

// 「イベントを開く」は上の固定の欄にあり、スマホには出ない（group.md 4.3）。スマホは「＋」→「イベント」
export async function openGroupEvent(page: Page) {
  if (isMobileWidth(page)) return openEvent(page)
  await page.locator('[data-test="open-group-event"]').click()
}

// グループのページから、このグループに1件投稿して、API の返事を返す。
// パソコンは上の固定の欄、スマホは「＋」（出す場所は「＋」が入れたまま、選び直さない）
export async function postInGroupPage(page: Page, text: string) {
  const mobile = isMobileWidth(page)
  if (mobile) await openCompose(page)
  const form = mobile ? composeDialog(page) : page.locator('[data-test="group-composer"] form')
  const content = form.getByRole('textbox', { name: '本文', exact: true })
  await content.fill(text)
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/posts',
  )
  await form.getByRole('button', { name: '投稿する', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  if (mobile) await expect(form).toBeHidden()
  else await expect(content).toHaveValue('')
  return response
}
