import { expect, test, type Page, type Response } from '@playwright/test'

import { apply, eventDialog, eventValues, fillEvent } from '../../fixtures/events.ts'
import { signUpAnother } from '../../fixtures/follows.ts'
import {
  createGroup,
  groupAction,
  groupCard,
  newWord,
  pressGroupAction,
  requestRows,
  writeGroupPost,
} from '../../fixtures/groups.ts'
import { newText, postCard } from '../../fixtures/posts.ts'
import { newUser, signUp } from '../../fixtures/user.ts'

const confirmation = (page: Page) => page.getByRole('dialog', { name: '確認', exact: true })
const settingsTab = (page: Page, tab: string) => page.locator(`#group-settings-tab-${tab}`)
const isReply = (response: Response, path: string, method: string) =>
  new URL(response.url()).pathname === path && response.request().method() === method

const TO_APPROVAL =
  '参加方法を「承認制」に変えますか？ これまでの投稿もメンバーだけが見られるようになります。リポストは消え、メンバーでない人のイベントの申し込みは取り消しになり、本人に通知します'
const TO_OPEN =
  '参加方法を「誰でも入れる」に変えますか？ これまでの投稿も、ログインしている全員が見られるようになります。承認待ちの人は、全員メンバーになります'

async function changePolicy(page: Page, id: number, policy: 'open' | 'approval', name?: string) {
  await settingsTab(page, 'edit').click()
  if (name) await page.getByRole('textbox', { name: 'グループ名', exact: true }).fill(name)
  await page.locator(`input[name="joinPolicy"][value="${policy}"]`).check()
  await page.locator('[data-test="save-group"]').click()
  await expect(confirmation(page).locator('.v-card-text')).toHaveText(
    policy === 'approval' ? TO_APPROVAL : TO_OPEN,
  )
  const saved = page.waitForResponse((response) => isReply(response, `/api/groups/${id}`, 'PATCH'))
  await confirmation(page).getByRole('button', { name: '変更する', exact: true }).click()
  expect((await saved).status()).toBe(200)
  await expect(page.getByText('保存しました', { exact: true })).toBeVisible()
  await expect(settingsTab(page, 'edit')).toHaveAttribute('aria-selected', 'true')
}

async function approve(page: Page, username: string) {
  await page.getByRole('button', { name: `承認する（@${username}）`, exact: true }).click()
  await expect(requestRows(page)).toHaveCount(0)
}

test('名前と参加方法を変え、部外者の申し込みを取り消し、承認待ちをメンバーにする', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const name = `${newWord()}の公開の会`
  const group = await createGroup(page, { name })
  const text = newText('参加方法を変えても残る投稿')
  await writeGroupPost(page, name, text)
  await page.locator('[data-test="open-group-event"]').click()
  const values = eventValues()
  await fillEvent(page, values)
  const created = page.waitForResponse((response) => isReply(response, '/api/posts', 'POST'))
  await eventDialog(page).getByRole('button', { name: '投稿する', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  const event: { id: number } = await response.json()
  await expect(eventDialog(page)).toBeHidden()
  const b = await signUpAnother(page)
  try {
    await b.page.goto(group.path)
    await expect(postCard(b.page, text)).toBeVisible()
    await expect(groupAction(b.page)).toHaveText('参加する')
    await b.page.goto(`/posts/${event.id}`)
    await apply(b.page)
    await expect(b.page.locator('[data-test="event-role"]')).toHaveText('参加予定')

    await page.goto(`${group.path}/settings?tab=edit`)
    const renamed = `${newWord()}の承認の会`
    await changePolicy(page, group.id, 'approval', renamed)
    await b.page.goto(group.path)
    await expect(b.page.locator('[data-test="group-name"]')).toHaveText(renamed)
    await expect(b.page.locator('[data-test="members-locked"]')).toBeVisible()
    await expect(postCard(b.page, text)).toHaveCount(0)
    // 実際の返事で申し込みも消えたことを確認する。空の一覧だけでは通さない。
    await page.goto(`/posts/${event.id}`)
    const participants = await page.request.get(`/api/posts/${event.id}/participants`)
    expect(participants.status()).toBe(200)
    expect(await participants.json()).toMatchObject({ participants: [], waitingCount: 0 })
    await expect(page.locator('[data-test="event-count"]')).toHaveText('（参加 0/2人）')
    await b.page.goto('/events?tab=upcoming')
    await expect(b.page.getByText('参加予定のイベントはありません', { exact: true })).toBeVisible()
    await expect(postCard(b.page, values.title)).toHaveCount(0)

    await b.page.goto(group.path)
    await pressGroupAction(b.page, '参加を申請する')
    await page.goto(`${group.path}/settings?tab=requests`)
    await expect(requestRows(page)).toHaveCount(1)
    await changePolicy(page, group.id, 'open')
    await expect(settingsTab(page, 'requests')).toHaveCount(0)
    await b.page.reload()
    await expect(groupAction(b.page)).toHaveText('退会する')
    await expect(postCard(b.page, text)).toBeVisible()
    await expect(b.page.locator('[data-test="group-count"]')).toHaveText('メンバー 2人')
  } finally {
    await b.page.context().close()
  }
})

test('承認制のメンバーを外すと投稿が見えなくなり、もう一度申請できる', async ({ page }) => {
  test.slow()
  await signUp(page)
  const name = `${newWord()}の承認制`
  const group = await createGroup(page, { name, policy: 'approval' })
  const text = newText('外されると見えない投稿')
  await writeGroupPost(page, name, text)
  const b = await signUpAnother(page, { ...newUser(), displayName: `参加者${newWord()}` })
  try {
    await b.page.goto(group.path)
    await pressGroupAction(b.page, '参加を申請する')
    await page.goto(`${group.path}/settings?tab=requests`)
    await approve(page, b.user.username)
    await b.page.reload()
    await expect(postCard(b.page, text)).toBeVisible()
    await settingsTab(page, 'members').click()
    const row = page
      .locator('#group-settings-panel-members li')
      .filter({ hasText: b.user.username })
    await row.getByRole('button', { name: `外す（@${b.user.username}）`, exact: true }).click()
    await expect(confirmation(page)).toContainText(
      `${b.user.displayName}さんをグループから外しますか？`,
    )
    const removed = page.waitForResponse((response) =>
      isReply(response, `/api/groups/${group.id}/members/${b.user.username}`, 'DELETE'),
    )
    await confirmation(page).getByRole('button', { name: '外す', exact: true }).click()
    expect((await removed).status()).toBe(204)
    await expect(row).toHaveCount(0)
    await expect(
      page.getByText(`${b.user.displayName}さんをグループから外しました`, { exact: true }),
    ).toBeVisible()
    await b.page.reload()
    await expect(b.page.locator('[data-test="members-locked"]')).toBeVisible()
    await expect(postCard(b.page, text)).toHaveCount(0)
    await pressGroupAction(b.page, '参加を申請する')
    await expect(groupAction(b.page)).toHaveText('申請を取り下げる')
    await settingsTab(page, 'requests').click()
    await expect(requestRows(page)).toContainText(b.user.username)
  } finally {
    await b.page.context().close()
  }
})

test('削除すると一覧から消え、戻るで設定に来ず、別の人の続きの読み込みも404になる', async ({
  page,
}) => {
  test.slow()
  const owner = await signUp(page, { ...newUser(), displayName: `管理者${newWord()}` })
  const name = `${newWord()}の削除する会`
  const group = await createGroup(page, { name })
  // 本物の続きを作る。21件目は次のページにあり、先の20件が消えることを確かめる。
  const texts = Array.from({ length: 21 }, (_, index) => newText(`削除前の投稿${index}`))
  for (const text of texts) {
    const form = page.locator('[data-test="group-composer"] form')
    await form.getByRole('textbox', { name: '本文', exact: true }).fill(text)
    const created = page.waitForResponse((response) => isReply(response, '/api/posts', 'POST'))
    await form.getByRole('button', { name: '投稿する', exact: true }).click()
    expect((await created).status()).toBe(201)
    await expect(form.getByRole('textbox', { name: '本文', exact: true })).toHaveValue('')
  }
  const b = await signUpAnother(page)
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let cursorRequested = false
  await b.page.route(`**/api/groups/${group.id}/posts?*`, async (route) => {
    if (new URL(route.request().url()).searchParams.has('cursor')) {
      cursorRequested = true
      await held
    }
    await route.continue()
  })
  try {
    await b.page.goto(group.path)
    await expect(postCard(b.page, texts[20]!)).toBeVisible()
    await expect(b.page.locator('[data-test="group-owner"]')).toContainText(owner.displayName)
    await b.page.locator('#group-tabpanel article').last().scrollIntoViewIfNeeded()
    await b.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect.poll(() => cursorRequested).toBe(true)
    await page.goto(group.path)
    await groupAction(page).click()
    await expect(page).toHaveURL(`${group.path}/settings?tab=edit`)
    await page.locator('[data-test="delete-group"]').click()
    await expect(confirmation(page)).toContainText(`『${name}』を削除しますか？`)
    const deleted = page.waitForResponse((response) =>
      isReply(response, `/api/groups/${group.id}`, 'DELETE'),
    )
    await confirmation(page).getByRole('button', { name: '削除する', exact: true }).click()
    expect((await deleted).status()).toBe(204)
    await expect(page).toHaveURL('/groups?tab=joined')
    await expect(groupCard(page, name)).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(group.path)
    await expect(page.getByText('このグループは見つかりません', { exact: true })).toBeVisible()

    const missing = b.page.waitForResponse(
      (response) =>
        isReply(response, `/api/groups/${group.id}/posts`, 'GET') &&
        new URL(response.url()).searchParams.has('cursor'),
    )
    release()
    expect((await missing).status()).toBe(404)
    await expect(b.page.getByText('このグループは見つかりません', { exact: true })).toBeVisible()
    await expect(b.page.locator('#group-tabpanel')).toHaveCount(0)
    await expect(b.page.locator('[data-test="group-name"], [data-test="group-owner"]')).toHaveCount(
      0,
    )
    await expect(postCard(b.page, texts[20]!)).toHaveCount(0)
    await b.page.reload()
    await expect(b.page.getByText('このグループは見つかりません', { exact: true })).toBeVisible()
    await expect(b.page.locator('body')).not.toContainText(owner.displayName)
    await expect(postCard(b.page, texts[20]!)).toHaveCount(0)
  } finally {
    release()
    await b.page.context().close()
  }
})

test('メンバーと部外者が設定を開いても名前・タブ・操作を出さない', async ({ page }) => {
  test.slow()
  await signUp(page)
  const group = await createGroup(page, { name: `${newWord()}の管理者限定`, policy: 'approval' })
  const b = await signUpAnother(page)
  try {
    for (const role of ['部外者', 'メンバー']) {
      if (role === 'メンバー') {
        await b.page.goto(group.path)
        await pressGroupAction(b.page, '参加を申請する')
        await page.goto(`${group.path}/settings?tab=requests`)
        await approve(page, b.user.username)
      }
      const requests: string[] = []
      const watch = (request: import('@playwright/test').Request) => {
        const path = new URL(request.url()).pathname
        if (
          path === `/api/groups/${group.id}/requests` ||
          path === `/api/groups/${group.id}/members`
        )
          requests.push(path)
      }
      b.page.on('request', watch)
      await b.page.goto(`${group.path}/settings?tab=members`)
      await expect(b.page.getByText('このグループは見つかりません', { exact: true })).toBeVisible()
      await expect(b.page.getByRole('tab')).toHaveCount(0)
      await expect(
        b.page.locator(
          '[data-test="request"], [data-test="remove-member"], [data-test="save-group"], [data-test="delete-group"]',
        ),
      ).toHaveCount(0)
      expect(requests, `${role}では設定の一覧を読まない`).toEqual([])
      b.page.off('request', watch)
    }
  } finally {
    await b.page.context().close()
  }
})

test('保存の422が別のタブで届いてもフォーカスを動かさず、戻ると入力と理由が残る', async ({
  page,
}) => {
  await signUp(page)
  const group = await createGroup(page, { name: `${newWord()}の保存` })
  await page.goto(`${group.path}/settings?tab=edit`)
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let received = false
  const reason = 'このグループ名は使えません'
  await page.route(`**/api/groups/${group.id}`, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue()
    received = true
    await held
    await route.fulfill({
      status: 422,
      json: {
        code: 'VALIDATION_ERROR',
        message: '入力内容を確認してください',
        errors: [{ field: 'name', message: reason }],
      },
    })
  })
  try {
    const draft = `${newWord()}の書きかけ`
    await page.getByRole('textbox', { name: 'グループ名', exact: true }).fill(draft)
    await page.locator('[data-test="save-group"]').click()
    await expect.poll(() => received).toBe(true)
    const tab = settingsTab(page, 'members')
    await tab.click()
    await tab.focus()
    await expect(tab).toBeFocused()
    release()
    await expect(page.getByText('入力内容を確認してください', { exact: true })).toBeVisible()
    await expect(tab).toBeFocused()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await settingsTab(page, 'edit').click()
    await expect(page.getByRole('textbox', { name: 'グループ名', exact: true })).toHaveValue(draft)
    await expect(page.getByText(reason, { exact: true })).toBeVisible()
  } finally {
    release()
  }
})
