import { expect, test } from '@playwright/test'

import {
  attachImages,
  composeDialog,
  deletePost,
  imageViewer,
  newText,
  openCompose,
  openMenu,
  openPost,
  postCard,
  writePost,
} from '../../fixtures/posts.ts'
import { expectHome, newUser, signUp } from '../../fixtures/user.ts'

// 投稿・タイムライン（P-01〜P-04・TL-01・TL-06。docs/features/post.md・timeline.md）

test('タイムラインの投稿カードにある @ユーザー名からプロフィールを開く', async ({ page }) => {
  const account = newUser()
  const name = `投稿した${account.username}`
  await signUp(page, { ...account, displayName: name })
  const text = newText()
  await writePost(page, text)

  await postCard(page, text)
    .getByRole('link', { name: `@${account.username}`, exact: true })
    .click()
  await expect(page).toHaveURL(`/users/${account.username}`)
  await expect(page.getByRole('heading', { name, level: 2, exact: true })).toBeVisible()
})

test('投稿して詳細を開き、直して消すと、ひとつ前の画面へ戻る', async ({ page }) => {
  await signUp(page)
  const text = newText()
  await writePost(page, text)
  await expect(page.getByText('投稿しました')).toBeVisible()

  await openPost(page, text)
  await openMenu(page, text, '編集')
  const dialog = composeDialog(page)
  const edited = `${text}（直した）`
  await dialog.getByRole('textbox', { name: '本文' }).fill(edited)
  await dialog.getByRole('button', { name: '保存する' }).click()

  await expect(page.getByText('投稿を更新しました')).toBeVisible()
  await expect(postCard(page, edited)).toContainText('編集済み')

  await deletePost(page, edited)

  await expectHome(page)
  await expect(postCard(page, edited)).toHaveCount(0)
})

test('投稿できた返事だけが途切れても、同じ内容で送り直すと投稿は1つ', async ({ page }) => {
  await signUp(page)
  const text = newText('返事が途切れた投稿')
  const sent: { content?: unknown; requestKey?: unknown }[] = []
  const statuses: number[] = []
  const ids: number[] = []
  await page.route('**/api/posts', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    sent.push(route.request().postDataJSON() as { content?: unknown; requestKey?: unknown })
    // 要求は本物のサーバーへ届け、保存できた返事だけをブラウザへ渡さない。
    const response = await route.fetch({ maxRetries: 0 })
    statuses.push(response.status())
    ids.push(((await response.json()) as { id: number }).id)
    if (sent.length === 1) await route.abort('failed')
    else await route.fulfill({ response })
  })
  await openCompose(page)
  const dialog = composeDialog(page)
  const textbox = dialog.getByRole('textbox', { name: '本文' })
  await textbox.fill(text)
  await dialog.getByRole('button', { name: '投稿する' }).click()

  await expect(dialog.getByRole('alert')).toHaveText(
    '通信に失敗しました。時間をおいて再度お試しください',
  )
  await expect(textbox).toHaveValue(text)
  expect(sent).toHaveLength(1)
  expect(statuses).toEqual([201])
  expect(sent[0]?.requestKey).toMatch(/^[0-9a-f]{32}$/)

  await dialog.getByRole('button', { name: '投稿する' }).click()
  await expect(dialog).toBeHidden()
  await expect(postCard(page, text)).toHaveCount(1)
  expect(sent).toHaveLength(2)
  expect(sent.map((input) => input.content)).toEqual([text, text])
  expect(sent[1]?.requestKey).toBe(sent[0]?.requestKey)
  expect(statuses).toEqual([201, 201])
  expect(ids[0]).toEqual(expect.any(Number))
  expect(ids[1]).toBe(ids[0])

  await page.reload()
  await expectHome(page)
  await expect(postCard(page, text)).toHaveCount(1)
  expect(sent).toHaveLength(2)
})

test('他人の投稿は直すことも消すこともできず、消えた投稿は「見つかりません」', async ({
  page,
  browser,
}) => {
  await signUp(page)
  const text = newText()
  await writePost(page, text)
  const path = await openPost(page, text)

  const other = await (await browser.newContext()).newPage()
  await signUp(other)
  await other.goto(path)
  await expect(postCard(other, text)).toBeVisible()
  await expect(postCard(other, text).getByRole('button', { name: '投稿のメニュー' })).toHaveCount(0)

  await deletePost(page, text)
  await other.reload()

  await expect(other.getByText('この投稿は見つかりません')).toBeVisible()
  await other.context().close()
})

test('書きかけで閉じると確かめ、破棄すると消える', async ({ page }) => {
  await signUp(page)
  await openCompose(page)
  const dialog = composeDialog(page)
  const textbox = dialog.getByRole('textbox', { name: '本文' })
  await textbox.fill('書きかけ')

  await dialog.getByRole('button', { name: '閉じる' }).click()
  await expect(page.getByText('編集内容を破棄しますか？')).toBeVisible()
  await page.getByRole('button', { name: 'キャンセル' }).click()
  await expect(textbox).toHaveValue('書きかけ')

  await dialog.getByRole('button', { name: '閉じる' }).click()
  await page.getByRole('button', { name: '破棄する' }).click()
  await expect(dialog).toBeHidden()

  await openCompose(page)
  await expect(textbox).toHaveValue('')
})

test('ほかの人が投稿すると「新しい投稿」が出て、押すと読める', async ({ page, browser }) => {
  // 60秒待たずに済むように、時計を差し替える（画面を開く前に）
  await page.clock.install()
  await signUp(page)
  // 一覧を読み終わってから、相手に投稿してもらう
  await expect(
    page.locator('article').first().or(page.getByText('まだ投稿がありません')),
  ).toBeVisible()

  const other = await (await browser.newContext()).newPage()
  await signUp(other)
  const text = newText()
  await writePost(other, text)
  await other.context().close()

  await page.clock.runFor(61_000)
  const button = page.getByRole('button', { name: /新しい投稿 (\d+件|100件以上)/ })
  await expect(button).toBeVisible()
  await button.click()

  await expect(postCard(page, text)).toBeVisible()
  await expect(button).toHaveCount(0)
})

test('画像を2枚付けて投稿し、大きく表示して移り、編集で1枚外す', async ({ page }) => {
  await signUp(page)
  await openCompose(page)
  const dialog = composeDialog(page)
  const text = newText()
  await dialog.getByRole('textbox', { name: '本文' }).fill(text)
  await attachImages(page, 2)
  await dialog.getByRole('button', { name: '投稿する' }).click()

  const images = postCard(page, text).locator('[data-test="media"] img')
  await expect(images).toHaveCount(2)
  // S3 の置き場から、実際に読めている
  await expect
    .poll(() =>
      images.evaluateAll((list) => list.map((img) => (img as HTMLImageElement).naturalWidth)),
    )
    .toEqual([300, 280])

  const first = postCard(page, text).getByRole('button', { name: '画像1' })
  // 開くのと矢印はキーボードで押す。下の2つはフォーカスの位置を確かめるが、
  // Safari はマウスで押してもボタンにフォーカスが移らない
  await first.press('Enter')
  const viewer = imageViewer(page)
  await expect(viewer.getByRole('img', { name: '画像1' })).toBeVisible()
  // 開き終わると、フォーカスがダイアログに入る。その前に矢印を押すと、
  // Vuetify の「開いて最初のフォーカス」の見張りが「閉じる」へ移してしまう
  await expect(viewer.locator('.v-overlay__content')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(viewer.getByRole('img', { name: '画像2' })).toBeVisible()
  await viewer.getByRole('button', { name: '前の画像' }).press('Enter')
  await expect(viewer.getByRole('img', { name: '画像1' })).toBeVisible()
  // 端に着いて「前の画像」が消えても、キーボードの位置は残る
  await expect(viewer.getByRole('button', { name: '次の画像' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(first).toBeFocused()

  await openMenu(page, text, '編集')
  await expect(dialog.locator('[data-test="attached-image"]')).toHaveCount(2)
  await dialog.getByRole('button', { name: '画像2を外す' }).click()
  await dialog.getByRole('button', { name: '保存する' }).click()

  await expect(page.getByText('投稿を更新しました')).toBeVisible()
  await expect(images).toHaveCount(1)
  await expect(postCard(page, text)).toContainText('編集済み')
})

test('中身が画像でないファイルは、付けずに理由を出す', async ({ page }) => {
  await signUp(page)
  await openCompose(page)
  const dialog = composeDialog(page)

  await dialog.getByLabel('画像を選ぶ').setInputFiles({
    name: 'photo.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('これは画像ではありません'),
  })

  await expect(dialog.getByRole('alert')).toHaveText('JPEG・PNG・WebP・GIF の画像を選んでください')
  await expect(dialog.locator('[data-test="attached-image"]')).toHaveCount(0)
})
