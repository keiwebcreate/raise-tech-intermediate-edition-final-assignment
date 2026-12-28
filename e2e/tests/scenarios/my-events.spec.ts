import { expect, test, type Page, type Response } from '@playwright/test'

import { apply } from '../../fixtures/events.ts'
import { signUpAnother } from '../../fixtures/follows.ts'
import { writeBookEvent } from '../../fixtures/my-events.ts'
import { postCard } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

function listReply(page: Page, pathname: string, tab?: string) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url())
    return (
      url.pathname === pathname &&
      response.request().method() === 'GET' &&
      (tab === undefined || url.searchParams.get('tab') === tab)
    )
  })
}

// 空の返事では合格にしない。同じオンラインのイベントが含まれる本文を調べる。
async function expectPrivateList(response: Response, title: string, secret: string) {
  expect(response.status()).toBe(200)
  const text = await response.text()
  expect(text).not.toContain(secret)
  expect(text).not.toMatch(/"online_?url"/i)
  const body: { items: { event: { title: string; locationType: string } }[] } = JSON.parse(text)
  expect(body.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        event: expect.objectContaining({ title, locationType: 'online' }),
      }),
    ]),
  )
}

async function expectPrivateCard(page: Page, title: string, secret: string) {
  const card = postCard(page, title)
  await expect(card).toBeVisible()
  await expect(card.locator('[data-test="event-place"]')).toHaveText('オンライン')
  await expect(card.locator('[data-test="event-url"]')).toHaveCount(0)
  expect(await card.evaluate((element) => element.outerHTML)).not.toContain(secret)
}

async function openMyEvents(
  page: Page,
  tab: 'upcoming' | 'hosting' | 'past',
  title: string,
  secret: string,
) {
  const reply = listReply(page, '/api/events', tab)
  await page.goto(`/events?tab=${tab}`)
  await expectPrivateList(await reply, title, secret)
  await expectPrivateCard(page, title, secret)
  await expect(page.locator(`#events-tab-${tab}`)).toHaveAttribute('aria-selected', 'true')
}

test('課題本つきのイベントが自分と本の一覧に出て、取り消し・再参加・中止を反映し、URL を漏らさない', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const { book, values, path } = await writeBookEvent(page)
  const bookReply = listReply(page, `/api/books/${book.id}/events`)
  await page.reload()
  await expect(page).toHaveURL(new RegExp(`/books/${book.id}\\?tab=events$`))
  await expectPrivateList(await bookReply, values.title, values.onlineUrl)
  await expectPrivateCard(page, values.title, values.onlineUrl)

  const participant = await signUpAnother(page)
  const other = participant.page
  try {
    await other.goto(path)
    await apply(other)
    // 詳細では同じ URL を見られる人で、一覧には返らないことを確かめる。
    await expect(other.locator('[data-test="event-url"]')).toHaveAttribute('href', values.onlineUrl)
    await other.setViewportSize({ width: 375, height: 812 })
    await other.goto('/')
    await other.getByRole('button', { name: 'メニューを開く', exact: true }).click()
    const upcoming = listReply(other, '/api/events', 'upcoming')
    await other
      .locator('.v-navigation-drawer')
      .getByRole('link', { name: 'イベント', exact: true })
      .click()
    await expect(other).toHaveURL(/\/events\?tab=upcoming$/)
    await expect(other.locator('.v-navigation-drawer')).not.toBeInViewport()
    await expectPrivateList(await upcoming, values.title, values.onlineUrl)
    await expectPrivateCard(other, values.title, values.onlineUrl)
    await expect(other.locator('[data-test="event-role"]')).toHaveText('参加予定')

    await other.getByRole('button', { name: '参加を取り消す', exact: true }).click()
    const confirmation = other.getByRole('dialog', { name: '確認', exact: true })
    await expect(confirmation).toContainText('参加を取り消しますか？')
    const canceled = other.waitForResponse(
      (response) =>
        response.url().endsWith('/participation') && response.request().method() === 'DELETE',
    )
    await confirmation.getByRole('button', { name: '取り消す', exact: true }).click()
    expect((await canceled).status()).toBe(200)
    await expect(postCard(other, values.title)).toHaveCount(0)
    await expect(other.getByText('参加予定のイベントはありません', { exact: true })).toBeVisible()
    await expect(other.locator('#events-tabpanel')).toBeFocused()
    await other.reload()
    await expect(other.getByText('参加予定のイベントはありません', { exact: true })).toBeVisible()

    await other.goto(path)
    await apply(other)
    await openMyEvents(page, 'hosting', values.title, values.onlineUrl)
    await expect(page.locator('[data-test="event-role"]')).toHaveText('開催者')
    await expect(page.locator('[data-test="event-action"]')).toHaveCount(0)
    // カードの題名から詳細へ進み、同じイベントを中止する。
    await page.getByRole('link', { name: values.title, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await page.getByRole('button', { name: '投稿のメニュー', exact: true }).click()
    await page.locator('[data-test="call-off"]').click()
    const callOff = page.waitForResponse(
      (response) =>
        response.url().endsWith('/event_cancellation') && response.request().method() === 'POST',
    )
    await page
      .getByRole('dialog', { name: '確認', exact: true })
      .getByRole('button', { name: '中止する', exact: true })
      .click()
    expect((await callOff).status()).toBe(200)
    await expect(page.getByText('イベントを中止しました', { exact: true })).toBeVisible()

    await page.goto('/events?tab=hosting')
    await expect(page.getByText('開いたイベントはありません', { exact: true })).toBeVisible()
    await openMyEvents(page, 'past', values.title, values.onlineUrl)
    await expect(page.locator('[data-test="event-status"]')).toHaveText('中止')
    await expect(page.locator('[data-test="event-role"]')).toHaveText('開催者')
    await openMyEvents(other, 'past', values.title, values.onlineUrl)
    await expect(other.locator('[data-test="event-status"]')).toHaveText('中止')
    await expect(other.locator('[data-test="event-role"]')).toHaveText('参加者')
    await expect(other.locator('[data-test="event-action"]')).toHaveCount(0)
    await other.goto('/events?tab=upcoming')
    await expect(other.getByText('参加予定のイベントはありません', { exact: true })).toBeVisible()

    const pastBookReply = listReply(page, `/api/books/${book.id}/events`)
    await page.goto(`/books/${book.id}?tab=events`)
    await expectPrivateList(await pastBookReply, values.title, values.onlineUrl)
    await expectPrivateCard(page, values.title, values.onlineUrl)
    await expect(postCard(page, values.title).locator('[data-test="event-status"]')).toHaveText(
      '中止',
    )
  } finally {
    await other.context().close()
  }
})
