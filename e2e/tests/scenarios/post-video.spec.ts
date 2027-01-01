import { expect, test, type Page, type Request } from '@playwright/test'

import { eventDialog, eventValues, fillEvent, openEvent } from '../../fixtures/events.ts'
import {
  attachImages,
  composeDialog,
  newText,
  openCompose,
  openMenu,
  openPost,
  postCard,
} from '../../fixtures/posts.ts'
import { startHeldUpload } from '../../fixtures/heldUpload.ts'
import { signUp } from '../../fixtures/user.ts'
import {
  attachVideo,
  canPlayVideo,
  postVideo,
  VIDEO_SKIP_REASON,
  videoFixture,
} from '../../fixtures/videos.ts'

// どれも画面から動画を付けるので、手元の動画を読めないブラウザでは飛ばす
test.beforeEach(async ({ page }) => {
  test.skip(!(await canPlayVideo(page)), VIDEO_SKIP_REASON)
})

const isVideoPut = (request: Request) =>
  request.method() === 'PUT' && new URL(request.url()).port === '9091'

async function prepare(page: Page) {
  await signUp(page)
  await openCompose(page)
  const text = newText('動画の投稿')
  await composeDialog(page).getByRole('textbox', { name: '本文', exact: true }).fill(text)
  return text
}

async function submit(page: Page) {
  const dialog = composeDialog(page)
  await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
  await expect(dialog).toBeHidden()
}

async function save(page: Page) {
  const dialog = composeDialog(page)
  await dialog.getByRole('button', { name: '保存する', exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('本物の S3Mock へ直接 PUT し、秘密を付けず、停止した動画を再読み込み後も表示する', async ({
  page,
}) => {
  const text = await prepare(page)
  // このテストでは route を置かず、CORS もブラウザと本物の S3Mock で確かめる。
  const put = page.waitForRequest(isVideoPut)
  await attachVideo(page)
  const request = await put
  expect(new URL(request.url()).origin).toBe('http://127.0.0.1:9091')
  const headers = await request.allHeaders()
  expect(headers['content-type']).toBe('video/mp4')
  for (const name of ['cookie', 'x-csrf-token', 'x-xsrf-token', 'x-user-id']) {
    expect(headers).not.toHaveProperty(name)
  }
  await submit(page)
  const video = postVideo(postCard(page, text))
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBe(320)
  await expect(video).toHaveJSProperty('paused', true)
  const url = page.url()
  await video.click({ position: { x: 30, y: 20 } })
  await expect(page).toHaveURL(url)
  // 映像を押した場合と、本文から詳細を開く場合を区別する。
  await page.reload()
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBe(320)
  await expect(video).toHaveJSProperty('paused', true)
  await openPost(page, text)
  await expect(video).toBeVisible()
})

test('編集で動画から画像2枚、さらに動画へ替え、本文だけなら media を送らない', async ({ page }) => {
  test.slow() // 作成と3回の編集を、本物の S3 とサーバーで行う。
  const text = await prepare(page)
  await attachVideo(page)
  await submit(page)
  const card = postCard(page, text)
  await expect(postVideo(card)).toBeVisible()

  await openMenu(page, text, '編集')
  const dialog = composeDialog(page)
  await expect(dialog.getByLabel('選んだ動画')).toBeVisible()
  await expect(dialog.locator('[data-test="attached-image"]')).toHaveCount(0)
  await dialog.getByRole('button', { name: '動画を外す', exact: true }).click()
  await attachImages(page, 2)
  await save(page)
  await expect(postVideo(card)).toHaveCount(0)
  const images = card.locator('[data-test="media"] img')
  await expect(images).toHaveCount(2)
  await expect
    .poll(() =>
      images.evaluateAll((list) => list.map((el) => (el as HTMLImageElement).naturalWidth)),
    )
    .toEqual([300, 280])

  await openMenu(page, text, '編集')
  await dialog.getByRole('button', { name: '画像2を外す', exact: true }).click()
  await dialog.getByRole('button', { name: '画像1を外す', exact: true }).click()
  await attachVideo(page)
  await save(page)
  await expect(images).toHaveCount(0)
  const video = postVideo(card)
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBe(320)
  // 読むための署名付き URL は返事ごとに更新されるので、動画の置き場を比較する。
  const sourcePath = new URL((await video.getAttribute('src'))!).pathname

  await openMenu(page, text, '編集')
  const edited = `${text} 本文だけ直した`
  await dialog.getByRole('textbox', { name: '本文', exact: true }).fill(edited)
  const patch = page.waitForRequest(
    (request) => request.method() === 'PATCH' && /\/api\/posts\/\d+$/.test(request.url()),
  )
  await save(page)
  expect((await patch).postDataJSON()).not.toHaveProperty('media')
  const keptVideo = postVideo(postCard(page, edited))
  await expect.poll(() => keptVideo.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBe(320)
  expect(new URL((await keptVideo.getAttribute('src'))!).pathname).toBe(sourcePath)
})

test('最初の PUT が失敗したら投稿せず、新しいキーで送り直して投稿できる', async ({ page }) => {
  const text = await prepare(page)
  const keys: string[] = []
  page.on('response', async (response) => {
    if (response.url().endsWith('/api/media/videos') && response.request().method() === 'POST') {
      const body = (await response.json()) as { key: string }
      keys.push(body.key)
    }
  })
  let puts = 0
  await page.route('http://127.0.0.1:9091/**', async (route) => {
    if (!isVideoPut(route.request())) return route.continue()
    puts += 1
    if (puts === 1) await route.abort('failed')
    else await route.continue()
  })
  const dialog = composeDialog(page)
  await dialog.getByLabel('動画を選ぶ', { exact: true }).setInputFiles(videoFixture())
  await expect(dialog.getByRole('alert')).toHaveText('動画の送信に失敗しました')
  await expect(dialog.getByRole('button', { name: '投稿する', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('textbox', { name: '本文', exact: true })).toHaveValue(text)
  await expect(dialog.getByLabel('選んだ動画')).toBeVisible()
  expect(keys).toHaveLength(1)
  await dialog.getByRole('button', { name: 'もう一度送る', exact: true }).click()
  await expect(dialog.locator('[data-test="video-status"]')).toHaveText('動画の準備ができました')
  await expect.poll(() => keys.length).toBe(2)
  expect(keys[0]).not.toBe(keys[1])
  expect(puts).toBe(2)
  await submit(page)
  await expect(postVideo(postCard(page, text))).toBeVisible()
})

test('送信中に閉じて破棄すると実際の PUT が中断され、開き直すと見本がない', async ({ page }) => {
  await prepare(page)
  const held = await startHeldUpload()
  try {
    // 送り先だけを、返事をしない受け口に替える（ほかの返事は本物のまま）
    await page.route('**/api/media/videos', async (route) => {
      const response = await route.fetch()
      const body = (await response.json()) as object
      await route.fulfill({ response, json: { ...body, uploadUrl: held.url } })
    })
    const dialog = composeDialog(page)
    await dialog.getByLabel('動画を選ぶ', { exact: true }).setInputFiles(videoFixture())
    await held.received
    await expect(dialog.locator('[data-test="video-status"]')).toHaveText('動画を送信しています')
    await expect(dialog.getByRole('button', { name: '投稿する', exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: '閉じる', exact: true }).click()
    const confirmation = page.getByRole('dialog', { name: '確認', exact: true })
    await expect(confirmation).toContainText('編集内容を破棄しますか？')
    expect(held.isAborted()).toBe(false)
    await confirmation.getByRole('button', { name: '破棄する', exact: true }).click()
    await held.aborted
    await expect(dialog).toBeHidden()
  } finally {
    await held.close()
  }
  await openCompose(page)
  await expect(composeDialog(page).getByLabel('選んだ動画')).toHaveCount(0)
  await expect(composeDialog(page).getByRole('textbox', { name: '本文', exact: true })).toHaveValue(
    '',
  )
})

test('長すぎる動画と文字ファイルは送り先を求めず、動画がある間は画像を選べない', async ({
  page,
}) => {
  await prepare(page)
  let uploads = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/media/videos') && request.method() === 'POST') uploads += 1
  })
  const dialog = composeDialog(page)
  const input = dialog.getByLabel('動画を選ぶ', { exact: true })
  await input.setInputFiles(videoFixture('too-long.mp4'))
  await expect(dialog.getByRole('alert')).toHaveText('動画は100MB・2分20秒までです')
  await expect(dialog.getByLabel('選んだ動画')).toHaveCount(0)
  await input.setInputFiles({
    name: 'text.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('文字'),
  })
  await expect(dialog.getByRole('alert')).toHaveText('MP4 の動画を選んでください')
  await expect(dialog.getByLabel('選んだ動画')).toHaveCount(0)
  expect(uploads).toBe(0)
  await attachVideo(page)
  await expect(dialog.getByRole('button', { name: '画像', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: '動画を外す', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '画像', exact: true })).toBeEnabled()
})

test('VP9 の MP4 は本物の 422 で断られ、見本を残し、正しい動画へ替えると投稿できる', async ({
  page,
}) => {
  test.skip(!(await canPlayVideo(page, 'vp9.mp4')), VIDEO_SKIP_REASON)
  const text = await prepare(page)
  const dialog = composeDialog(page)
  await attachVideo(page, 'vp9.mp4')
  const source = await dialog.getByLabel('選んだ動画').getAttribute('src')
  const rejected = page.waitForResponse(
    (response) => response.url().endsWith('/api/posts') && response.request().method() === 'POST',
  )
  await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
  const response = await rejected
  expect(response.status()).toBe(422)
  expect(await response.json()).toMatchObject({
    code: 'VALIDATION_ERROR',
    errors: [{ field: 'media', message: 'MP4 の動画を選んでください' }],
  })
  await expect(dialog.locator('[data-test="media-error"]')).toHaveText('MP4 の動画を選んでください')
  await expect(dialog.getByLabel('選んだ動画')).toHaveAttribute('src', source!)
  await expect(dialog.getByRole('button', { name: '動画を外す', exact: true })).toBeFocused()
  await expect(dialog.getByRole('button', { name: '投稿する', exact: true })).toBeDisabled()
  await expect(postCard(page, text)).toHaveCount(0)
  await attachVideo(page)
  await expect(dialog.locator('[data-test="media-error"]')).toHaveCount(0)
  await submit(page)
  await expect(postVideo(postCard(page, text))).toBeVisible()
})

test('イベントの投稿に動画を付けると、詳細に動画とイベントのカードが出る', async ({ page }) => {
  test.slow() // 日時を含むイベントの入力と、動画の送信・検証を行う。
  await signUp(page)
  await openEvent(page)
  const values = eventValues()
  await fillEvent(page, values)
  await attachVideo(page)
  await eventDialog(page).getByRole('button', { name: '投稿する', exact: true }).click()
  await expect(eventDialog(page)).toBeHidden()
  await openPost(page, values.title)
  const card = postCard(page, values.title)
  await expect(card.locator('[data-test="event-card"]')).toBeVisible()
  await expect(postVideo(card)).toBeVisible()
  await expect
    .poll(() => postVideo(card).evaluate((el: HTMLVideoElement) => el.videoWidth))
    .toBe(320)
})

test('読めない動画は理由を表示し、320px の詳細でも操作列がカードの内側に収まる', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const text = await prepare(page)
  await attachVideo(page)
  await submit(page)
  await openPost(page, text)
  const card = postCard(page, text)
  await expect(postVideo(card)).toBeVisible()
  await page.route('http://127.0.0.1:9091/**', (route) =>
    route.request().method() === 'GET' ? route.abort('failed') : route.continue(),
  )
  await page.reload()
  await expect(card.locator('[data-test="video-broken"]')).toHaveText('動画を表示できません')
  await expect(postVideo(card)).toHaveCount(0)
  const bounds = await card.evaluate((article) => {
    const outer = article.getBoundingClientRect()
    const actions = article.querySelector('.actions')!.getBoundingClientRect()
    return {
      outer: { top: outer.top, bottom: outer.bottom, left: outer.left, right: outer.right },
      actions: {
        top: actions.top,
        bottom: actions.bottom,
        left: actions.left,
        right: actions.right,
      },
    }
  })
  expect(bounds.actions.top).toBeGreaterThanOrEqual(bounds.outer.top)
  expect(bounds.actions.bottom).toBeLessThanOrEqual(bounds.outer.bottom)
  expect(bounds.actions.left).toBeGreaterThanOrEqual(bounds.outer.left)
  expect(bounds.actions.right).toBeLessThanOrEqual(bounds.outer.right)
})
