import { expect, type Frame, type Page, type Request, type Response } from '@playwright/test'

import { apply, eventValues, writeEvent } from './events.ts'
import { follow, signUpAnother } from './follows.ts'
import { deletePost, newText, openPost, postCard } from './posts.ts'
import { newUser, signUp } from './user.ts'

export const notificationBell = (page: Page) =>
  page.locator('nav[aria-label="メニュー"] a[href="/notifications"]')

export const notificationCards = (page: Page) => page.locator('ul.notifications > li > article')
export const notificationCard = (page: Page, text: string) =>
  notificationCards(page).filter({ hasText: text })

const isReply = (response: Response, path: string, method = 'GET') =>
  new URL(response.url()).pathname === path && response.request().method() === method

// 60秒を待たずに開き直す。0件も、実際の数の返事を受け取ってから画面を調べる。
export async function refreshBell(page: Page, count: number) {
  // URL だけで選ぶと、前の文書で始まった要求の返事も拾う。
  // 新しい主文書が開いた後に始まった要求だけを、Request の同一性で選ぶ。
  let committed = false
  const requests = new Set<Request>()
  const navigated = (frame: Frame) => {
    if (frame === page.mainFrame()) committed = true
  }
  const requested = (request: Request) => {
    if (
      committed &&
      request.method() === 'GET' &&
      new URL(request.url()).pathname === '/api/notifications/unread_count'
    )
      requests.add(request)
  }
  page.on('framenavigated', navigated)
  page.on('request', requested)
  try {
    const reply = page.waitForResponse(
      (response) =>
        requests.has(response.request()) && isReply(response, '/api/notifications/unread_count'),
    )
    const [, response] = await Promise.all([page.goto('/'), reply])
    expect(response.status()).toBe(200)
    expect(await response.json()).toEqual({ count })
    await expect(notificationBell(page)).toHaveAccessibleName(
      count === 0 ? '通知' : count === 100 ? '通知（未読100件以上）' : `通知（未読${count}件）`,
    )
    await expect(notificationBell(page).locator('[data-test="unread-count"]')).toHaveCount(
      count === 0 ? 0 : 1,
    )
  } finally {
    page.off('framenavigated', navigated)
    page.off('request', requested)
  }
}

// 空でない一覧用。既読の成功と未読0の返事を待ち、読み込み前の「数がない」で通さない。
export async function readNotifications(page: Page, count: number, reopen = false) {
  const listing = page.waitForResponse((response) => isReply(response, '/api/notifications'))
  const reading = page.waitForResponse((response) =>
    isReply(response, '/api/notifications/read', 'POST'),
  )
  const zero = page.waitForResponse(
    async (response) =>
      isReply(response, '/api/notifications/unread_count') &&
      response.status() === 200 &&
      ((await response.json()) as { count: number }).count === 0,
  )
  if (reopen) await page.reload()
  else await notificationBell(page).click()
  expect((await listing).status()).toBe(200)
  expect((await reading).status()).toBe(200)
  await zero
  await expect(page.getByRole('heading', { name: '通知', exact: true })).toBeVisible()
  await expect(notificationCards(page)).toHaveCount(count)
  await expect(notificationBell(page)).toHaveAccessibleName('通知')
  await expect(notificationBell(page).locator('[data-test="unread-count"]')).toHaveCount(0)
}

export async function cancelNotifiedEvent(page: Page, title: string) {
  await postCard(page, title).getByRole('button', { name: '投稿のメニュー' }).click()
  await page.locator('[data-test="call-off"]').click()
  const confirmation = page.getByRole('dialog', { name: '確認', exact: true })
  await expect(confirmation).toContainText(
    'このイベントを中止しますか？ 中止は取り消せません。参加者とキャンセル待ちの人に通知します',
  )
  const reply = page.waitForResponse(
    (response) =>
      /\/api\/posts\/\d+\/event_cancellation$/.test(new URL(response.url()).pathname) &&
      response.request().method() === 'POST',
  )
  await confirmation.getByRole('button', { name: '中止する', exact: true }).click()
  expect((await reply).status()).toBe(200)
  await expect(page.getByText('イベントを中止しました', { exact: true })).toBeVisible()
}

export const longNotificationText = () =>
  newText('N')
    .replaceAll(' ', '')
    .replace(/\d/g, (digit) => String.fromCharCode(65 + Number(digit)))
    .padEnd(50, 'A')
    .slice(0, 50)

// 品質確認も実データで作る。長い人名のフォローと、削除後も残る長い題名の中止通知。
export async function openLongNotifications(page: Page) {
  const recipient = await signUp(page)
  const actor = await signUpAnother(page, { ...newUser(), displayName: longNotificationText() })
  try {
    const values = await writeEvent(
      actor.page,
      eventValues({ title: longNotificationText(), capacity: '2' }),
    )
    const path = await openPost(actor.page, values.title)
    await page.goto(path)
    await apply(page)
    await follow(actor.page, recipient.username)
    await actor.page.goto(path)
    await cancelNotifiedEvent(actor.page, values.title)
    await deletePost(actor.page, values.title)
    await refreshBell(page, 2)
    await readNotifications(page, 2)
    await expect(notificationCards(page).locator('[data-test="unread-mark"]')).toHaveCount(2)
    await expect(notificationCard(page, actor.user.displayName)).toBeVisible()
    await expect(notificationCard(page, values.title)).toBeVisible()
    await expect(notificationCard(page, values.title).locator('a')).toHaveCount(0)
  } finally {
    await actor.page.context().close()
  }
}

export async function openEmptyNotifications(page: Page) {
  await signUp(page)
  await refreshBell(page, 0)
  const reply = page.waitForResponse((response) => isReply(response, '/api/notifications'))
  await notificationBell(page).click()
  expect((await reply).status()).toBe(200)
  await expect(page.getByText('まだ通知はありません', { exact: true })).toBeVisible()
  await expect(notificationCards(page)).toHaveCount(0)
}

export async function openMaximumBadge(page: Page) {
  // ホームの99+だけを作る。一覧・既読API・ほかの要求は差し替えない。
  await page.route('**/api/notifications/unread_count', (route) =>
    route.fulfill({ json: { count: 100 } }),
  )
  await signUp(page)
  await refreshBell(page, 100)
  await expect(notificationBell(page).locator('[data-test="unread-count"]')).toHaveText('99+')
}
