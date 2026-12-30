import { expect, type Page } from '@playwright/test'

import { newText, openCompose, openMenu, postCard } from './posts.ts'

export type EventValues = {
  title: string
  starts: string
  ends: string
  deadline: string
  locationType: 'venue' | 'online'
  venue: string
  onlineUrl: string
  capacity: string
}

// 実行日の日本時間から作る。年や月をまたいでも、必ず未来の日付になる。
export function eventValues(values: Partial<EventValues> = {}): EventValues {
  const day = (after: number) =>
    new Date(Date.now() + 9 * 60 * 60 * 1000 + after * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)
  return {
    title: newText('読書会'),
    starts: day(7),
    ends: day(7),
    deadline: day(6),
    locationType: 'online',
    venue: '渋谷のカフェ',
    onlineUrl: `https://meet.example/${newText('reading').replaceAll(' ', '-')}`,
    capacity: '2',
    ...values,
  }
}

// 「ふつう」のモーダルは「本文」で探すので、イベントは「説明」で探す。
export const eventDialog = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.getByRole('textbox', { name: '説明', exact: true }) })

export async function openEvent(page: Page) {
  await openCompose(page)
  await page.locator('[data-test="kind-event"]').click()
  await expect(eventDialog(page)).toBeVisible()
}

async function chooseTime(page: Page, label: string, value: string) {
  const control = eventDialog(page).getByRole('combobox', { name: label, exact: true })
  await control.press('ArrowDown')
  // 候補は一部ずつ描画されるので、数字キーで候補へ移動してから選ぶ。
  for (const digit of value) await page.keyboard.press(digit)
  const menuId = await control.getAttribute('aria-controls')
  await page.locator(`[id="${menuId}"]`).getByRole('option', { name: value, exact: true }).click()
  await expect(control).toHaveValue(value)
  await expect(control).toHaveAttribute('aria-expanded', 'false')
}

// 日時だけを入れる。複製の題名・説明・場所・定員・本には触れない。
export async function fillEventTimes(
  page: Page,
  values: Pick<EventValues, 'starts' | 'ends' | 'deadline'>,
) {
  await fillStartAndEnd(page, values)
  await fillDeadline(page, values.deadline)
}

async function fillStartAndEnd(page: Page, values: Pick<EventValues, 'starts' | 'ends'>) {
  const dialog = eventDialog(page)
  await dialog.getByLabel('開始の日付', { exact: true }).fill(values.starts)
  for (const [label, value] of [
    ['開始の時', '14'],
    ['開始の分', '05'],
  ]) {
    await chooseTime(page, label, value)
  }
  await dialog.getByLabel('終了の日付', { exact: true }).fill(values.ends)
  for (const [label, value] of [
    ['終了の時', '16'],
    ['終了の分', '10'],
  ]) {
    await chooseTime(page, label, value)
  }
}

async function fillDeadline(page: Page, deadline: string) {
  const dialog = eventDialog(page)
  await dialog.getByLabel('締め切りの日付', { exact: true }).fill(deadline)
  for (const [label, value] of [
    ['締め切りの時', '23'],
    ['締め切りの分', '55'],
  ]) {
    await chooseTime(page, label, value)
  }
}

// 6つとも、実際の読み上げ名で選ぶ（開始・終了・締め切りの時と分）。
export async function fillEvent(page: Page, values: EventValues) {
  const dialog = eventDialog(page)
  await dialog.getByRole('textbox', { name: '説明', exact: true }).fill(values.title)
  await dialog.getByRole('textbox', { name: '題名', exact: true }).fill(values.title)
  await fillStartAndEnd(page, values)
  await dialog
    .getByRole('radio', {
      name: values.locationType === 'online' ? 'オンライン' : '会場',
      exact: true,
    })
    .check()
  await dialog
    .getByRole('textbox', {
      name: values.locationType === 'online' ? 'オンラインの URL' : '会場',
      exact: true,
    })
    .fill(values.locationType === 'online' ? values.onlineUrl : values.venue)
  await dialog.getByRole('textbox', { name: '定員', exact: true }).fill(values.capacity)
  await fillDeadline(page, values.deadline)
}

// S-15 の同じ題名のカードにある「複製」を押す。
export async function openCopy(page: Page, title: string) {
  await postCard(page, title)
    .getByRole('button', { name: `複製（${title}）`, exact: true })
    .click()
  await expect(eventDialog(page)).toBeVisible()
  await expect(eventDialog(page).locator('[data-test="kind-event"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
}

export async function writeEvent(page: Page, values = eventValues()) {
  await openEvent(page)
  await fillEvent(page, values)
  await eventDialog(page).getByRole('button', { name: '投稿する', exact: true }).click()
  await expect(eventDialog(page)).toBeHidden()
  await expect(postCard(page, values.title)).toBeVisible()
  return values
}

export async function apply(page: Page) {
  const response = page.waitForResponse(
    (response) =>
      /\/api\/posts\/\d+\/participation$/.test(response.url()) &&
      response.request().method() === 'PUT',
  )
  await page.locator('[data-test="event-action"]').click()
  const result = await response
  expect(result.status()).toBe(200)
  return result
}

export const participantsDialog = (page: Page) =>
  page.getByRole('dialog', { name: '参加者の一覧', exact: true })

// クリック前に待ち始め、画面の表示と実際の API の返事をどちらも確認できるようにする。
export async function openParticipants(page: Page) {
  const reply = page.waitForResponse(
    (response) =>
      /\/api\/posts\/\d+\/participants$/.test(response.url()) &&
      response.request().method() === 'GET',
  )
  const button = page.getByRole('button', { name: /^参加 \d+\/\d+人、参加者の一覧を開く$/ })
  await expect(button).toBeVisible()
  const bounds = await button.boundingBox()
  expect(bounds?.height).toBeGreaterThanOrEqual(24)
  await button.click()
  const response = await reply
  expect(response.status()).toBe(200)
  await expect(participantsDialog(page).locator('[data-test="participants-host"]')).toBeVisible()
  return response
}

export async function openEventEdit(page: Page, title: string) {
  await openMenu(page, title, '編集')
  await expect(eventDialog(page)).toBeVisible()
  await expect(
    eventDialog(page).getByRole('button', { name: '保存する', exact: true }),
  ).toBeVisible()
}

export async function saveEventChanges(page: Page) {
  const reply = page.waitForResponse(
    (response) =>
      /\/api\/posts\/\d+$/.test(response.url()) && response.request().method() === 'PATCH',
  )
  await eventDialog(page).getByRole('button', { name: '保存する', exact: true }).click()
  const response = await reply
  expect(response.status()).toBe(200)
  const saved: { event: Record<string, unknown> } = await response.json()
  expect(saved.event).not.toHaveProperty('onlineUrl')
  await expect(eventDialog(page)).toBeHidden()
  await expect(page.getByText('投稿を更新しました', { exact: true })).toBeVisible()
}
