import { expect, test } from '@playwright/test'

import {
  apply,
  eventDialog,
  eventValues,
  fillEvent,
  openEvent,
  writeEvent,
} from '../../fixtures/events.ts'
import { openPost, postCard } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

test('4人でイベントを開き、参加・満席・キャンセル待ち・取り消し・繰り上げを確かめる', async ({
  page,
  browser,
}) => {
  await signUp(page)
  const values = await writeEvent(page)
  const card = postCard(page, values.title)
  await expect(card.locator('[data-test="event-status"]')).toHaveText('残り2席')
  await expect(card.locator('[data-test="event-count"]')).toHaveText('（参加 0/2人）')
  await expect(card.locator('[data-test="event-url"]')).toHaveCount(0)
  const path = await openPost(page, values.title)

  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()))
  try {
    const [a, b, c] = await Promise.all(contexts.map((context) => context.newPage()))
    for (const participant of [a!, b!, c!]) {
      await signUp(participant)
      await participant.goto(path)
      await expect(participant.locator('[data-test="event-card"]')).toBeVisible()
    }
    // 全員が開いてから、サーバーの返事による人数の更新を順に見る。
    await apply(a!)
    await expect(a!.getByText('参加が決まりました', { exact: true })).toBeVisible()
    await expect(a!.locator('[data-test="event-url"]')).toHaveAttribute('href', values.onlineUrl)
    await apply(b!)
    await expect(b!.locator('[data-test="event-status"]')).toHaveText('満席')
    await c!.reload()
    await expect(c!.locator('[data-test="event-action"]')).toHaveText('キャンセル待ちに申し込む')
    const waitingResponse = await apply(c!)
    const body = await waitingResponse.text()
    expect(body).not.toContain(values.onlineUrl)
    expect(JSON.parse(body)).not.toHaveProperty('onlineUrl')
    await expect(c!.locator('[data-test="event-role"]')).toHaveText('キャンセル待ち（1番目）')
    await expect(c!.locator('[data-test="event-url"]')).toHaveCount(0)

    await a!.locator('[data-test="event-action"]').click()
    const confirmation = a!.getByRole('dialog', { name: '確認', exact: true })
    await expect(confirmation).toContainText(
      '参加を取り消しますか？ 席はキャンセル待ちの人に回ります。',
    )
    await expect(confirmation.getByRole('button', { name: '戻る', exact: true })).toBeVisible()
    const canceled = a!.waitForResponse(
      (response) =>
        response.url().endsWith('/participation') && response.request().method() === 'DELETE',
    )
    await confirmation.getByRole('button', { name: '取り消す', exact: true }).click()
    expect((await canceled).status()).toBe(200)
    await expect(a!.getByText('参加を取り消しました', { exact: true })).toBeVisible()
    await expect(a!.locator('[data-test="event-url"]')).toHaveCount(0)
    await expect(a!.locator('[data-test="event-action"]')).toBeFocused()

    await c!.reload()
    await expect(c!.locator('[data-test="event-role"]')).toHaveText('参加予定')
    await expect(c!.locator('[data-test="event-url"]')).toHaveAttribute('href', values.onlineUrl)
    await expect(c!.locator('[data-test="event-count"]')).toHaveText('参加 2/2人')
  } finally {
    for (const context of contexts) await context.close()
  }
})

test('題名と会場が空なら欄の下に誤りを出し、順にフォーカスして、直すと会場が一覧に出る', async ({
  page,
}) => {
  await signUp(page)
  await openEvent(page)
  const values = eventValues({ locationType: 'venue' })
  await fillEvent(page, values)
  const dialog = eventDialog(page)
  const title = dialog.getByRole('textbox', { name: '題名', exact: true })
  const venue = dialog.getByRole('textbox', { name: '会場', exact: true })
  await title.fill('')
  await venue.fill('')
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/posts') && request.method() === 'POST')
      requests.push(request.url())
  })
  await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
  await expect(title).toBeFocused()
  await expect(title).toHaveAccessibleDescription('題名を入力してください')
  await expect(venue).toHaveAccessibleDescription('会場を入力してください')
  expect(requests).toHaveLength(0)
  await title.fill(values.title)
  await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
  await expect(venue).toBeFocused()
  await venue.fill(values.venue)
  await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(postCard(page, values.title).locator('[data-test="event-place"]')).toHaveText(
    values.venue,
  )
  expect(requests).toHaveLength(1)
})

test('題名の日本語変換を確定する Enter では投稿しない', async ({ page }) => {
  await signUp(page)
  await openEvent(page)
  await fillEvent(page, eventValues())
  const dialog = eventDialog(page)
  const title = dialog.getByRole('textbox', { name: '題名', exact: true })
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/posts') && request.method() === 'POST')
      requests.push(request.url())
  })
  await title.focus()
  // CDP の IME を使い、ブラウザ自身に composition と trusted keydown を発生させる。
  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Input.imeSetComposition', {
      text: '読書会',
      selectionStart: 3,
      selectionEnd: 3,
    })
    await page.evaluate(() => {
      document.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'Enter') return
          const target = event.target as HTMLElement
          target.dataset.imeCheck = JSON.stringify({
            composing: event.isComposing,
            trusted: event.isTrusted,
            prevented: event.defaultPrevented,
          })
        },
        { once: true },
      )
    })
    await title.press('Enter')
    await expect(title).toHaveAttribute(
      'data-ime-check',
      JSON.stringify({ composing: true, trusted: true, prevented: true }),
    )
    await expect(dialog).toBeVisible()
    expect(requests).toHaveLength(0)
  } finally {
    await session.detach()
  }
})
