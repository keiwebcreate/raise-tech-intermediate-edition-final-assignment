import { expect, type Page } from '@playwright/test'

import { eventDialog, eventValues, fillEvent, type EventValues } from './events.ts'
import { signUpAnother } from './follows.ts'
import {
  choosePostPlace,
  createGroup,
  leave,
  newWord,
  pressGroupAction,
  requestRows,
} from './groups.ts'
import { signUp } from './user.ts'
import { composeDialog, openCompose } from './posts.ts'

export const COPY_DROPPED_MESSAGE =
  '元のグループには投稿できないため、出す場所を『自分のタイムライン』にしました'

// このページの B が、別の A の承認制グループでイベントを作って退会する。
// API や部品の状態を差し替えず、品質確認でも同じ実際の流れを使う。
export async function writeEventThenLeave(page: Page, values: EventValues = eventValues()) {
  const member = await signUp(page)
  const owner = await signUpAnother(page)
  const name = `${newWord()}の承認制の会`
  try {
    const group = await createGroup(owner.page, { name, policy: 'approval' })
    await page.goto(group.path)
    await pressGroupAction(page, '参加を申請する')
    await owner.page.goto(`${group.path}/settings?tab=requests`)
    await expect(requestRows(owner.page)).toHaveCount(1)
    await owner.page
      .getByRole('button', { name: `承認する（@${member.username}）`, exact: true })
      .click()
    await expect(requestRows(owner.page)).toHaveCount(0)
    await page.reload()
    // グループ上部のイベントボタンはスマホに出ないため、共通の投稿ボタンを使う。
    await openCompose(page)
    // 時刻にも select があるため、既存補助で場所を選んでからイベントへ切り替える。
    await choosePostPlace(page, composeDialog(page), name)
    await composeDialog(page).locator('[data-test="kind-event"]').click()
    await fillEvent(page, values)
    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/posts' && response.request().method() === 'POST',
    )
    await eventDialog(page).getByRole('button', { name: '投稿する', exact: true }).click()
    const response = await created
    expect(response.status()).toBe(201)
    const saved: { id: number; group: { id: number } } = await response.json()
    expect(saved.group.id).toBe(group.id)
    await expect(eventDialog(page)).toBeHidden()
    await expect(page.getByText(`${name}に投稿しました`, { exact: true })).toBeVisible()
    await leave(page, name)
    await page.goto('/events?tab=hosting')
    await expect(page.getByRole('link', { name: values.title, exact: true })).toBeVisible()
    return { values, name, id: saved.id }
  } finally {
    await owner.page.context().close()
  }
}
