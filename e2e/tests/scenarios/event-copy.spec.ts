import { expect, test, type Page, type Request, type Response } from '@playwright/test'

import { COPY_DROPPED_MESSAGE, writeEventThenLeave } from '../../fixtures/event-copy.ts'
import {
  eventDialog,
  eventValues,
  fillEventTimes,
  openCopy,
  writeEvent,
} from '../../fixtures/events.ts'
import { writeBookEvent } from '../../fixtures/my-events.ts'
import { composeDialog, openCompose, openPost, postCard } from '../../fixtures/posts.ts'
import { expectHome, fillLogin, logout, newUser, signUp } from '../../fixtures/user.ts'

const confirmation = (page: Page) => page.getByRole('dialog', { name: '確認', exact: true })
const isCreate = (request: Request) =>
  new URL(request.url()).pathname === '/api/posts' && request.method() === 'POST'

function watchCreates(page: Page) {
  const requests: Request[] = []
  page.on('request', (request) => {
    if (isCreate(request)) requests.push(request)
  })
  return requests
}

async function openList(page: Page, tab: 'hosting' | 'past', title: string, secret: string) {
  const reply = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return (
      url.pathname === '/api/events' &&
      url.searchParams.get('tab') === tab &&
      response.request().method() === 'GET'
    )
  })
  await page.goto(`/events?tab=${tab}`)
  await expectPrivateList(await reply, title, secret)
  const card = postCard(page, title)
  await expect(card).toBeVisible()
  await expect(card.locator('[data-test="event-place"]')).toHaveText('オンライン')
  await expect(card.locator('[data-test="event-url"]')).toHaveCount(0)
  expect(await card.evaluate((element) => element.outerHTML)).not.toContain(secret)
  await expect(page.locator(`#events-tab-${tab}`)).toHaveAttribute('aria-selected', 'true')
}

async function expectPrivateList(response: Response, title: string, secret: string) {
  expect(response.status()).toBe(200)
  const text = await response.text()
  const body: { items: { event: { title: string; locationType: string } }[] } = JSON.parse(text)
  // 対象が実際にある返事を調べ、空の一覧で安全と判定しない。
  expect(body.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        event: expect.objectContaining({ title, locationType: 'online' }),
      }),
    ]),
  )
  expect(text).not.toContain(secret)
  expect(text).not.toMatch(/"online_?url"/i)
}

test('中止した課題本つきオンラインイベントを複製し、日時だけ入れて投稿する', async ({ page }) => {
  test.slow()
  await signUp(page)
  const { book, values, path } = await writeBookEvent(page)
  await page.goto(path)
  await postCard(page, values.title).getByRole('button', { name: '投稿のメニュー' }).click()
  await page.locator('[data-test="call-off"]').click()
  const canceled = page.waitForResponse(
    (response) =>
      response.url().endsWith('/event_cancellation') && response.request().method() === 'POST',
  )
  await confirmation(page).getByRole('button', { name: '中止する', exact: true }).click()
  expect((await canceled).status()).toBe(200)
  await expect(page.getByText('イベントを中止しました', { exact: true })).toBeVisible()
  await openList(page, 'past', values.title, values.onlineUrl)
  await openCopy(page, values.title)
  const dialog = eventDialog(page)
  for (const [name, value] of [
    ['題名', values.title],
    ['説明', values.title],
    ['オンラインの URL', values.onlineUrl],
    ['定員', values.capacity],
  ]) {
    await expect(dialog.getByRole('textbox', { name, exact: true })).toHaveValue(value)
  }
  await expect(dialog.getByRole('radio', { name: 'オンライン', exact: true })).toBeChecked()
  await expect(dialog.locator('[data-test="attached-book"]')).toContainText(book.title)
  for (const prefix of ['開始', '終了', '締め切り']) {
    await expect(dialog.getByLabel(`${prefix}の日付`, { exact: true })).toHaveValue('')
    for (const suffix of ['時', '分']) {
      await expect(
        dialog.getByRole('combobox', { name: `${prefix}の${suffix}`, exact: true }),
      ).toHaveValue('')
    }
  }
  await fillEventTimes(page, values)
  const requests = watchCreates(page)
  const created = page.waitForResponse((response) => isCreate(response.request()))
  await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  const saved: { id: number } = await response.json()
  expect(`/posts/${saved.id}`).not.toBe(path)
  await expect(dialog).toBeHidden()
  await expect(page.getByText('投稿しました', { exact: true })).toBeVisible()
  await expect(postCard(page, values.title).locator('[data-test="copy-event"]')).toBeFocused()
  expect(requests).toHaveLength(1)
  await openList(page, 'hosting', values.title, values.onlineUrl)
  const copy = postCard(page, values.title)
  await expect(copy).toHaveCount(1)
  await expect(copy.getByRole('link', { name: values.title, exact: true })).toHaveAttribute(
    'href',
    `/posts/${saved.id}`,
  )
  await expect(copy.locator('[data-test="event-count"]')).toHaveText(
    `（参加 0/${values.capacity}人）`,
  )
  await openList(page, 'past', values.title, values.onlineUrl)
  const original = postCard(page, values.title)
  await expect(original).toHaveCount(1)
  await expect(original.getByRole('link', { name: values.title, exact: true })).toHaveAttribute(
    'href',
    path,
  )
  await expect(original.locator('[data-test="event-status"]')).toHaveText('中止')
})

test('詳細の「…」から複製し、未変更なら閉じ、変更したら破棄して通常投稿に残さない', async ({
  page,
}) => {
  await signUp(page)
  const values = await writeEvent(page, eventValues({ locationType: 'venue' }))
  await openPost(page, values.title)
  const requests = watchCreates(page)
  const menu = postCard(page, values.title).getByRole('button', { name: '投稿のメニュー' })
  const dialog = eventDialog(page)
  for (const dirty of [false, true]) {
    await menu.click()
    await page.locator('[data-test="copy"]').click()
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: '会場', exact: true })).toHaveValue(
      values.venue,
    )
    await expect(dialog.getByRole('textbox', { name: '説明', exact: true })).toHaveValue(
      values.title,
    )
    if (dirty) await dialog.getByRole('textbox', { name: '題名', exact: true }).fill('変更した題名')
    await dialog.getByRole('button', { name: '閉じる', exact: true }).click()
    if (dirty) {
      await expect(confirmation(page)).toContainText('編集内容を破棄しますか？')
      expect(requests).toHaveLength(0)
      await confirmation(page).getByRole('button', { name: '破棄する', exact: true }).click()
    }
    await expect(dialog).toBeHidden()
    await expect(confirmation(page)).toBeHidden()
    await expect(menu).toBeFocused()
  }
  await openCompose(page)
  await expect(composeDialog(page).getByRole('textbox', { name: '本文', exact: true })).toHaveValue(
    '',
  )
  await expect(composeDialog(page).locator('[data-test="kind-normal"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(requests).toHaveLength(0)
})

test('承認制グループを退会した開催者は、公開先の確認を通して1回だけ複製を投稿する', async ({
  page,
}) => {
  test.slow()
  const { values, name } = await writeEventThenLeave(page)
  const requests = watchCreates(page)
  await openCopy(page, values.title)
  const dialog = eventDialog(page)
  await expect(dialog.locator('[data-test="place-dropped"]')).toHaveText(COPY_DROPPED_MESSAGE)
  await expect(dialog.getByRole('combobox', { name: '出す場所', exact: true })).toHaveValue(
    '自分のタイムライン',
  )
  await fillEventTimes(page, values)
  const submit = dialog.getByRole('button', { name: '投稿する', exact: true })
  await submit.click()
  await expect(confirmation(page)).toContainText(`「${name}」のメンバーではなくなったため`)
  await expect(confirmation(page)).toContainText(
    'ログインしている人全員に公開されます。投稿しますか？',
  )
  expect(requests).toHaveLength(0)
  await confirmation(page).getByRole('button', { name: '戻る', exact: true }).click()
  await expect(confirmation(page)).toBeHidden()
  await expect(submit).toBeFocused()
  expect(requests).toHaveLength(0)
  await submit.click()
  await expect(confirmation(page)).toContainText(name)
  expect(requests).toHaveLength(0)
  const created = page.waitForResponse((response) => isCreate(response.request()))
  await confirmation(page).getByRole('button', { name: '投稿する', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  await expect(dialog).toBeHidden()
  await expect(page.getByText('投稿しました', { exact: true })).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0]!.postDataJSON()).not.toHaveProperty('groupId')
  expect(await response.json()).toHaveProperty('group', null)
})

test('別タブで利用者が替わったら複製を断り、元のカードを残して URL を返さない', async ({
  page,
  context,
}) => {
  test.slow()
  const other = await context.newPage()
  try {
    const next = await signUp(other, { ...newUser(), displayName: '次の利用者' })
    await logout(other)
    await signUp(page)
    const values = await writeEvent(page)
    await openList(page, 'hosting', values.title, values.onlineUrl)
    await other.goto('/')
    await expectHome(other)
    await logout(other)
    await fillLogin(other, next)
    await expectHome(other)
    const reply = page.waitForResponse(
      (response) => response.url().endsWith('/event_copy') && response.request().method() === 'GET',
    )
    await postCard(page, values.title).locator('[data-test="copy-event"]').click()
    const response = await reply
    expect(response.status()).toBe(409)
    const text = await response.text()
    expect(JSON.parse(text)).toHaveProperty('code', 'USER_CHANGED')
    expect(text).not.toContain(values.onlineUrl)
    expect(text).not.toMatch(/"online_?url"/i)
    await expect(
      page.getByText('別のアカウントに切り替わっています。ページを読み込み直してください', {
        exact: true,
      }),
    ).toBeVisible()
    await expect(page.getByRole('dialog', { name: '新しい投稿', exact: true })).toHaveCount(0)
    await expect(postCard(page, values.title)).toBeVisible()
    await expect(postCard(page, values.title).locator('[data-test="event-url"]')).toHaveCount(0)
    expect(
      await postCard(page, values.title).evaluate((element) => element.outerHTML),
    ).not.toContain(values.onlineUrl)
  } finally {
    await other.close()
  }
})
