import { expect, test } from '@playwright/test'

import { writeComment } from '../../fixtures/comments.ts'
import { apply, eventValues, writeEvent } from '../../fixtures/events.ts'
import { follow, signUpAnother } from '../../fixtures/follows.ts'
import { createGroup, pressGroupAction } from '../../fixtures/groups.ts'
import { like } from '../../fixtures/likes.ts'
import {
  cancelNotifiedEvent,
  notificationBell,
  notificationCard,
  notificationCards,
  readNotifications,
  refreshBell,
} from '../../fixtures/notifications.ts'
import { deletePost, newText, openPost, writePost } from '../../fixtures/posts.ts'
import { newUser, signUp } from '../../fixtures/user.ts'

test('ベルの読み直しは前の文書の遅い返事を使わず、新しい文書の本物の0件を確かめる', async ({
  page,
}) => {
  await signUp(page)
  // 前の画面の要求を先に始め、refreshBell が待ち始めた後、goto の直前に返す。
  let release!: () => void
  let intercepted!: () => void
  const held = new Promise<void>((resolve) => {
    intercepted = resolve
  })
  const send = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/notifications/unread_count?previous-document=1', async (route) => {
    intercepted()
    await send
    await route.fulfill({ json: { count: 77 } })
  })
  await page.evaluate(() => {
    void fetch('/api/notifications/unread_count?previous-document=1')
  })
  await held
  const goto = page.goto.bind(page)
  const previous = page.waitForResponse((response) =>
    new URL(response.url()).searchParams.has('previous-document'),
  )
  page.goto = async (...args) => {
    release()
    const old = await previous
    expect(await old.json()).toEqual({ count: 77 })
    return goto(...args)
  }
  try {
    await refreshBell(page, 0)
    await expect(notificationBell(page)).toHaveAccessibleName('通知')
    await expect(notificationBell(page).locator('[data-test="unread-count"]')).toHaveCount(0)
  } finally {
    page.goto = goto
    release()
    await page.unroute('**/api/notifications/unread_count?previous-document=1')
  }
})

test('いいね・コメント・フォローの3件を未読で読み、開き直すと既読になり、投稿へ移れる', async ({
  page,
}) => {
  test.slow()
  const a = await signUp(page, { ...newUser(), displayName: '通知を受け取るA' })
  const text = newText('通知用の投稿')
  await writePost(page, text)
  const path = await openPost(page, text)
  const b = await signUpAnother(page, { ...newUser(), displayName: '通知を送るB' })
  try {
    await b.page.goto(path)
    await like(b.page, text)
    const excerpt = '<b>すてきな本</b> #感想'
    await writeComment(b.page, excerpt)
    await follow(b.page, a.username)

    await refreshBell(page, 3)
    await expect(notificationBell(page).locator('[data-test="unread-count"]')).toHaveText('3')
    await readNotifications(page, 3)
    await expect(notificationCards(page).locator('[data-test="unread-mark"]')).toHaveCount(3)
    for (const text of [
      `${b.user.displayName}さんがあなたの投稿にいいねしました`,
      `${b.user.displayName}さんがあなたの投稿にコメントしました`,
      `${b.user.displayName}さんにフォローされました`,
    ])
      await expect(notificationCard(page, text)).toBeVisible()
    const comment = notificationCard(page, 'あなたの投稿にコメントしました')
    await expect(comment.locator('.excerpt')).toHaveText(excerpt)
    await expect(comment.locator('b')).toHaveCount(0)
    const colors = await notificationCards(page).evaluateAll((cards) =>
      cards.map((card) => getComputedStyle(card).backgroundColor),
    )
    expect(colors.every((color) => color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent')).toBe(
      true,
    )

    await readNotifications(page, 3, true)
    await expect(notificationCards(page).locator('[data-test="unread-mark"]')).toHaveCount(0)
    const readColors = await notificationCards(page).evaluateAll((cards) =>
      cards.map((card) => getComputedStyle(card).backgroundColor),
    )
    expect(readColors.every((color, index) => color !== colors[index])).toBe(true)
    await comment.locator('[data-test="notification-link"]').click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.getByRole('heading', { name: '投稿', exact: true })).toBeVisible()

    await refreshBell(b.page, 0)
    await expect(notificationBell(b.page).locator('[data-test="unread-count"]')).toHaveCount(0)
  } finally {
    await b.page.context().close()
  }
})

test('申し込みと待ちを知らせ、繰り上げと中止を読み、削除後の中止通知は残って押せない', async ({
  page,
}) => {
  test.slow()
  await signUp(page, { ...newUser(), displayName: '開催者A' })
  const values = await writeEvent(page, eventValues({ capacity: '2' }))
  const path = await openPost(page, values.title)
  // 定員の下限は2人。Dの通知を先に既読にし、B・Cによる未読2件を区別する。
  const d = await signUpAnother(page, { ...newUser(), displayName: '先に参加するD' })
  try {
    await d.page.goto(path)
    await apply(d.page)
    await refreshBell(page, 1)
    await readNotifications(page, 1)
  } finally {
    await d.page.context().close()
  }
  const b = await signUpAnother(page, { ...newUser(), displayName: '参加者B' })
  const c = await signUpAnother(page, { ...newUser(), displayName: '待つ人C' })
  try {
    await b.page.goto(path)
    await apply(b.page)
    await c.page.goto(path)
    await expect(c.page.locator('[data-test="event-action"]')).toHaveText(
      'キャンセル待ちに申し込む',
    )
    await apply(c.page)
    await expect(c.page.locator('[data-test="event-role"]')).toHaveText('キャンセル待ち（1番目）')
    await refreshBell(page, 2)
    await readNotifications(page, 3)
    await expect(notificationCards(page).locator('[data-test="unread-mark"]')).toHaveCount(2)
    await expect(
      notificationCard(page, `${b.user.displayName}さんが『${values.title}』に申し込みました`),
    ).toBeVisible()
    await expect(
      notificationCard(
        page,
        `${c.user.displayName}さんが『${values.title}』のキャンセル待ちに申し込みました`,
      ),
    ).toBeVisible()

    await b.page.locator('[data-test="event-action"]').click()
    const canceled = b.page.waitForResponse(
      (response) =>
        response.url().endsWith('/participation') && response.request().method() === 'DELETE',
    )
    await b.page
      .getByRole('dialog', { name: '確認', exact: true })
      .getByRole('button', { name: '取り消す', exact: true })
      .click()
    expect((await canceled).status()).toBe(200)
    await refreshBell(c.page, 1)
    await readNotifications(c.page, 1)
    await expect(
      notificationCard(
        c.page,
        `『${values.title}』の参加が決まりました（キャンセル待ちから繰り上がりました）`,
      ),
    ).toBeVisible()

    await page.goto(path)
    await cancelNotifiedEvent(page, values.title)
    await refreshBell(c.page, 1)
    await readNotifications(c.page, 2)
    const cancellation = notificationCard(c.page, `『${values.title}』は中止になりました`)
    await cancellation.locator('[data-test="notification-link"]').click()
    await expect(c.page).toHaveURL(new RegExp(`${path}$`))
    await expect(c.page.locator('[data-test="event-status"]')).toHaveText('中止')

    await deletePost(page, values.title)
    await refreshBell(c.page, 0)
    await readNotifications(c.page, 1)
    await expect(cancellation).toBeVisible()
    await expect(cancellation.locator('a, button, [role="link"]')).toHaveCount(0)
    await expect(cancellation).toHaveCSS('cursor', 'auto')
    const before = c.page.url()
    await cancellation.click()
    await expect(c.page).toHaveURL(before)
    await cancellation.locator('time').click()
    await expect(c.page).toHaveURL(before)
  } finally {
    await b.page.context().close()
    await c.page.context().close()
  }
})

test('グループの申請通知から設定で承認し、承認通知からグループへ移る', async ({ page }) => {
  test.slow()
  await signUp(page, { ...newUser(), displayName: '管理者A' })
  const name = newText('通知用の承認制グループ')
  const group = await createGroup(page, { name, policy: 'approval' })
  const b = await signUpAnother(page, { ...newUser(), displayName: '申請者B' })
  try {
    await b.page.goto(group.path)
    await pressGroupAction(b.page, '参加を申請する')
    await refreshBell(page, 1)
    await readNotifications(page, 1)
    const request = notificationCard(
      page,
      `${b.user.displayName}さんが『${name}』への参加を申請しました`,
    )
    await expect(request.locator('[data-test="notification-link"]')).toHaveAttribute(
      'href',
      `${group.path}/settings`,
    )
    await request.locator('[data-test="notification-link"]').click()
    await expect(page).toHaveURL(new RegExp(`${group.path}/settings$`))
    const approved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/groups/${group.id}/members/${b.user.username}` &&
        response.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: `承認する（@${b.user.username}）`, exact: true }).click()
    expect((await approved).status()).toBe(200)
    await expect(
      page.getByText(`${b.user.displayName}さんの参加を承認しました`, { exact: true }),
    ).toBeVisible()

    await refreshBell(b.page, 1)
    await readNotifications(b.page, 1)
    const approval = notificationCard(b.page, `『${name}』への参加が承認されました`)
    await expect(approval.locator('[data-test="notification-link"]')).toHaveAttribute(
      'href',
      group.path,
    )
    await approval.locator('[data-test="notification-link"]').click()
    await expect(b.page).toHaveURL(new RegExp(`${group.path}$`))
    await expect(b.page.locator('[data-test="group-name"]')).toHaveText(name)
  } finally {
    await b.page.context().close()
  }
})
