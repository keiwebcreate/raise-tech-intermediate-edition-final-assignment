import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

import {
  apply,
  eventDialog,
  eventValues,
  fillEvent,
  openEvent,
  openEventEdit,
  openParticipants,
  participantsDialog,
  saveEventChanges,
  writeEvent,
} from '../../fixtures/events.ts'
import { openPost, postCard } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'
import { signUpAnother } from '../../fixtures/follows.ts'

test('4人でイベントを開き、参加・満席・キャンセル待ち・取り消し・繰り上げを確かめる', async ({
  page,
  browser,
}) => {
  test.slow()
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

test('題名の日本語変換を確定する Enter では投稿しない', async ({ page, browserName }) => {
  test.skip(
    browserName !== 'chromium',
    '日本語の変換中を作る仕組み（CDP）が Chromium だけ。Safari は実機で確かめる',
  )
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

test('定員と参加者：開催者だけが待ちの名前を見られ、一覧から定員を増やすと繰り上がる', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const values = await writeEvent(page)
  const path = await openPost(page, values.title)
  const others: Awaited<ReturnType<typeof signUpAnother>>[] = []
  try {
    for (let index = 0; index < 3; index += 1) {
      const other = await signUpAnother(page)
      others.push(other)
      await other.page.goto(path)
      await apply(other.page)
    }
    await expect(others[2]!.page.locator('[data-test="event-role"]')).toHaveText(
      'キャンセル待ち（1番目）',
    )
    await page.reload()
    await expect(page.locator('[data-test="event-status"]')).toHaveText(
      '満席（キャンセル待ち 1人）',
    )
    // 一覧のモーダルを開く前の、満席の参加者ボタン自体も調べる。
    const names = await new AxeBuilder({ page })
      .withRules(['label-content-name-mismatch'])
      .analyze()
    expect(names.violations).toEqual([])
    await openParticipants(page)
    const dialog = participantsDialog(page)
    await expect(dialog.getByRole('heading', { name: '参加者（2人）', exact: true })).toBeVisible()
    const participants = dialog.locator('[data-test="participants-list"] a.name')
    await expect(participants).toHaveCount(2)
    for (let index = 0; index < 2; index += 1) {
      await expect(participants.nth(index)).toHaveAttribute(
        'href',
        `/users/${others[index]!.user.username}`,
      )
    }
    const waiting = dialog.locator('[data-test="participants-waiting"]')
    await expect(waiting).toContainText('1番目')
    await expect(waiting.locator('a.name')).toHaveAttribute(
      'href',
      `/users/${others[2]!.user.username}`,
    )
    await dialog.locator('[data-test="close-participants"]').click()
    await expect(page.locator('[data-test="event-participants"]')).toBeFocused()

    const participantPage = others[0]!.page
    await participantPage.reload()
    const participantReply = await openParticipants(participantPage)
    expect(await participantReply.json()).not.toHaveProperty('waiting')
    await expect(
      participantsDialog(participantPage).locator('[data-test="participants-waiting"]'),
    ).toHaveText('キャンセル待ち（1人）')
    await expect(
      participantsDialog(participantPage).locator('[data-test="participants-waiting"] a'),
    ).toHaveCount(0)
    await participantsDialog(participantPage).locator('[data-test="close-participants"]').click()

    await page.goto('/')
    const card = postCard(page, values.title)
    await expect(card.locator('[data-test="event-url"]')).toHaveCount(0)
    await expect(card).not.toContainText(values.onlineUrl)
    await openEventEdit(page, values.title)
    await expect(
      eventDialog(page).getByRole('textbox', { name: 'オンラインの URL', exact: true }),
    ).toHaveValue(values.onlineUrl)
    await eventDialog(page).getByRole('textbox', { name: '定員', exact: true }).fill('3')
    await saveEventChanges(page)
    await expect(card.locator('[data-test="event-count"]')).toHaveText('参加 3/3人')
    await expect(card.locator('[data-test="event-url"]')).toHaveCount(0)
    await expect(card).not.toContainText(values.onlineUrl)
    await others[2]!.page.reload()
    await expect(others[2]!.page.locator('[data-test="event-role"]')).toHaveText('参加予定')
    await expect(others[2]!.page.locator('[data-test="event-url"]')).toHaveAttribute(
      'href',
      values.onlineUrl,
    )
  } finally {
    for (const other of others) await other.page.context().close()
  }
})

test('場所と中止：会場へ変更すると URL が消え、中止すると参加操作と編集がなくなる', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const values = await writeEvent(page)
  const path = await openPost(page, values.title)
  const other = await signUpAnother(page)
  try {
    await other.page.goto(path)
    await apply(other.page)
    await expect(other.page.locator('[data-test="event-url"]')).toHaveAttribute(
      'href',
      values.onlineUrl,
    )
    await openEventEdit(page, values.title)
    await eventDialog(page).getByRole('radio', { name: '会場', exact: true }).check()
    await eventDialog(page).getByRole('textbox', { name: '会場', exact: true }).fill(values.venue)
    await saveEventChanges(page)
    await other.page.reload()
    await expect(other.page.locator('[data-test="event-place"]')).toHaveText(values.venue)
    await expect(other.page.locator('[data-test="event-url"]')).toHaveCount(0)
    await expect(other.page.locator('article')).not.toContainText(values.onlineUrl)
    await expect(other.page.locator('article')).toContainText('編集済み')
    await page.goto('/')
    const card = postCard(page, values.title)
    await expect(card).not.toContainText(values.onlineUrl)
    await card.getByRole('button', { name: '投稿のメニュー' }).click()
    await page.locator('[data-test="call-off"]').click()
    const confirmation = page.getByRole('dialog', { name: '確認', exact: true })
    await expect(confirmation).toContainText('このイベントを中止しますか？ 中止は取り消せません')
    const reply = page.waitForResponse(
      (response) =>
        response.url().endsWith('/event_cancellation') && response.request().method() === 'POST',
    )
    await confirmation.getByRole('button', { name: '中止する', exact: true }).click()
    expect((await reply).status()).toBe(200)
    await expect(page.getByText('イベントを中止しました', { exact: true })).toBeVisible()
    await expect(card.locator('[data-test="event-status"]')).toHaveText('中止')
    await card.getByRole('button', { name: '投稿のメニュー' }).click()
    await expect(page.locator('[data-test="edit"], [data-test="call-off"]')).toHaveCount(0)
    await expect(page.locator('[data-test="delete"]')).toBeVisible()
    await other.page.reload()
    await expect(other.page.locator('[data-test="event-status"]')).toHaveText('中止')
    await expect(other.page.locator('[data-test="event-action"]')).toHaveCount(0)
  } finally {
    await other.page.context().close()
  }
})
