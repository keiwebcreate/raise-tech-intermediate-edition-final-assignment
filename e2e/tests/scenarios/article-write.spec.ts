import { expect, test, type Page } from '@playwright/test'
import {
  addBlock,
  addImageBlock,
  articleCard,
  articleImageFile,
  openArticleEditor,
  publishArticle,
  selectBlock,
  togglePreview,
} from '../../fixtures/articles.ts'
import { addManualBook } from '../../fixtures/books.ts'
import { mockSearch, candidate, saveRecord } from '../../fixtures/books.ts'
import { signUpAnother } from '../../fixtures/follows.ts'
import { createGroup, newWord } from '../../fixtures/groups.ts'
import { bookPicker, composeDialog, newText, openCompose, openMenu } from '../../fixtures/posts.ts'
import { isMobileWidth } from '../../fixtures/screen.ts'
import { signUp } from '../../fixtures/user.ts'

const confirmation = (page: Page) => page.getByRole('dialog', { name: '確認', exact: true })
const blocks = (page: Page) => page.locator('[data-test="block-editor"]')

async function start(page: Page, title = newText('書く記事')) {
  await openArticleEditor(page)
  await page.getByRole('textbox', { name: '題名', exact: true }).fill(title)
  await page.getByRole('textbox', { name: '段落', exact: true }).fill('最初の段落')
  return title
}

async function readableImages(page: Page, count: number) {
  const images = page.locator('[data-test="article-image"] img')
  await expect(images).toHaveCount(count)
  for (const image of await images.all()) {
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
  }
}

test('5種類・見出し画像・本を書き、入れ替え・削除・復元・プレビューから公開する', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, { status: '読みたい' })
  await mockSearch(page, [candidate({ title: book.title, bookId: book.id })])
  await page.goto('/')
  const title = await start(page)
  await page.locator('[data-test="attach-book"]').click()
  const picker = bookPicker(page)
  await picker.getByLabel('題名か ISBN で探す').fill(book.title)
  await picker.getByRole('button', { name: '検索', exact: true }).click()
  await picker.getByRole('button', { name: `選ぶ（${book.title}）`, exact: true }).click()
  await expect(page.locator('[data-test="attached-book"]')).toContainText(book.title)
  const file = await articleImageFile(page)
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-test="pick-header-image"]').click()
  await (await chooser).setFiles(file)
  await expect(page.locator('[data-test="remove-header-image"]')).toBeVisible()
  await addBlock(page, 'heading', '先頭へ動かす見出し')
  await addBlock(page, 'quote', '引用した言葉')
  await addBlock(page, 'list', '最初の項目\n次の項目')
  await addImageBlock(page, '本文画像の説明')
  await selectBlock(blocks(page).nth(1))
  await blocks(page).nth(1).locator('[data-test="move-up"]').click()
  await selectBlock(blocks(page).nth(2))
  await blocks(page).nth(2).locator('[data-test="remove-block"]').click()
  await expect(page.locator('[data-test="removed-block"]')).toContainText('引用を消しました')
  await page.locator('[data-test="restore-block"]').click()
  await expect(blocks(page)).toHaveCount(5)
  await togglePreview(page)
  const body = page.locator('[data-test="article-body"]')
  await expect(body.locator('[data-test^="block-"]')).toHaveText([
    '先頭へ動かす見出し',
    '最初の段落',
    '引用した言葉',
    '最初の項目次の項目',
    '本文画像の説明',
  ])
  await readableImages(page, 2)
  await publishArticle(page)
  expect(
    await body
      .locator('[data-test^="block-"]')
      .evaluateAll((items) => items.map((item) => item.tagName)),
  ).toEqual(['H3', 'P', 'BLOCKQUOTE', 'UL', 'FIGURE'])
  await expect(body.locator('[data-test^="block-"]')).toHaveText([
    '先頭へ動かす見出し',
    '最初の段落',
    '引用した言葉',
    '最初の項目次の項目',
    '本文画像の説明',
  ])
  await expect(
    articleCard(page, title).getByRole('link', { name: new RegExp(book.title) }),
  ).toBeVisible()
  await readableImages(page, 2)
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(page).toHaveURL('/')
  await expect(articleCard(page, title)).toBeVisible()
  await expect(page.getByRole('textbox', { name: '題名', exact: true })).toHaveCount(0)
})

test('公開した記事の題名と画像を直し、触らない画像と更新を読み込み直しても保つ', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const title = await start(page)
  await addImageBlock(page, '残す画像')
  await addImageBlock(page, '外す画像')
  await publishArticle(page)
  const kept = await page.locator('[data-test="block-image"] img').first().getAttribute('src')
  // 署名URLは読み直すと変わり得るため、画像の保存先パスを比べる。
  const keptPath = new URL(kept!, page.url()).pathname
  await openMenu(page, title, '編集')
  await expect(page.getByRole('heading', { name: '記事の編集', exact: true })).toBeVisible()
  const changed = newText('直した記事')
  await page.getByRole('textbox', { name: '題名', exact: true }).fill(changed)
  await selectBlock(blocks(page).last())
  await blocks(page).last().locator('[data-test="remove-block"]').click()
  await addImageBlock(page, '足した画像')
  await page.locator('[data-test="submit-article"]').click()
  await expect(page.getByText('記事を更新しました', { exact: true })).toBeVisible()
  await expect(articleCard(page, changed)).toContainText('編集済み')
  await page.reload()
  await expect(articleCard(page, changed)).toContainText('編集済み')
  await expect(page.locator('[data-test="block-image"] figcaption')).toHaveText([
    '残す画像',
    '足した画像',
  ])
  await expect(page.locator('[data-test="article-body"]')).not.toContainText('外す画像')
  const source = await page.locator('[data-test="block-image"] img').first().getAttribute('src')
  expect(new URL(source!, page.url()).pathname).toBe(keptPath)
  await readableImages(page, 2)
})

test('承認制グループから公開し、非メンバーへ漏らさずスマホの＋からも場所を引き継ぐ（N-25）', async ({
  page,
}) => {
  test.slow()
  const owner = await signUp(page)
  const groupName = `${newWord()}承認制`
  const group = await createGroup(page, { name: groupName, policy: 'approval' })
  // 「記事を書く」は上の固定の欄にあり、スマホには出ない。スマホは「＋」→「記事」
  if (isMobileWidth(page)) {
    await openCompose(page)
    await composeDialog(page).locator('[data-test="kind-article"]').click()
  } else await page.locator('[data-test="write-group-article"]').click()
  const title = newText('限定記事')
  const secret = newText('限定本文')
  await page.getByRole('textbox', { name: '題名', exact: true }).fill(title)
  await page.getByRole('textbox', { name: '段落', exact: true }).fill(secret)
  await page.locator('[data-test="submit-article"]').click()
  await expect(confirmation(page)).toContainText(groupName)
  const created = page.waitForResponse(
    (reply) =>
      new URL(reply.url()).pathname === '/api/articles' && reply.request().method() === 'POST',
  )
  await confirmation(page).getByRole('button', { name: '公開する', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  expect(response.request().postDataJSON().groupId).toBe(group.id)
  await expect(page.locator('[data-test="article-body"]')).toContainText(secret)
  const detail = new URL(page.url()).pathname
  await page.goto(group.path)
  await expect(articleCard(page, title)).toBeVisible()
  const outsider = await signUpAnother(page)
  try {
    const timelineReply = outsider.page.waitForResponse(
      (reply) => new URL(reply.url()).pathname === '/api/timeline',
    )
    await outsider.page.reload()
    const timeline = await timelineReply
    expect(timeline.status()).toBe(200)
    expect(await timeline.text()).not.toContain(title)
    await expect(outsider.page.getByRole('heading', { name: 'ホーム', exact: true })).toBeVisible()
    await expect(articleCard(outsider.page, title)).toHaveCount(0)
    const profileReply = outsider.page.waitForResponse(
      (reply) => new URL(reply.url()).pathname === `/api/users/${owner.username}/articles`,
    )
    await outsider.page.goto(`/users/${owner.username}?tab=articles`)
    expect((await profileReply).status()).toBe(200)
    expect((await (await profileReply).json()).items).toEqual([])
    await expect(outsider.page.getByText('まだ記事がありません', { exact: true })).toBeVisible()
    await expect(articleCard(outsider.page, title)).toHaveCount(0)
    const detailReply = outsider.page.waitForResponse(
      (reply) => new URL(reply.url()).pathname === `/api${detail}`,
    )
    await outsider.page.goto(detail)
    const missing = await detailReply
    expect(missing.status()).toBe(404)
    expect(await missing.text()).not.toContain(secret)
    await expect(outsider.page.getByText('この投稿は見つかりません', { exact: true })).toBeVisible()
    await expect(outsider.page.locator('body')).not.toContainText(title)
    await expect(outsider.page.locator('body')).not.toContainText(secret)
  } finally {
    await outsider.page.context().close()
  }
  await page.setViewportSize({ width: 375, height: 812 })
  await openCompose(page)
  await composeDialog(page).locator('[data-test="kind-article"]').click()
  await expect(page).toHaveURL(`/articles/new?group=${group.id}`)
  await expect(page.locator('.v-select__selection')).toContainText(groupName)
  await expect(page.getByRole('textbox', { name: '段落', exact: true })).toHaveValue('')
})

test('離れる確認のキャンセルで本文を保ち、破棄でホームへ移り M-01 の記事でも確認する', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const title = await start(page)
  // スマホの書く画面には下のメニューがないので、「×」で離れる
  const leave = isMobileWidth(page)
    ? page.locator('[data-test="close-editor"]')
    : page.getByRole('link', { name: 'ホーム', exact: true })
  await leave.click()
  await expect(confirmation(page)).toContainText('保存していない変更があります。破棄しますか？')
  await confirmation(page).getByRole('button', { name: 'キャンセル', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '題名', exact: true })).toHaveValue(title)
  await expect(page.getByRole('textbox', { name: '段落', exact: true })).toHaveValue('最初の段落')
  await leave.click()
  await confirmation(page).getByRole('button', { name: '破棄する', exact: true }).click()
  await expect(page).toHaveURL('/')
  await openCompose(page)
  const dialog = composeDialog(page)
  await dialog.getByRole('textbox', { name: '本文', exact: true }).fill('投稿の書きかけ')
  const article = dialog.locator('[data-test="kind-article"]')
  await article.click()
  await expect(confirmation(page)).toContainText('編集内容を破棄しますか？')
  await confirmation(page).getByRole('button', { name: 'キャンセル', exact: true }).click()
  await expect(article).toBeFocused()
  await expect(dialog.getByRole('textbox', { name: '本文', exact: true })).toHaveValue(
    '投稿の書きかけ',
  )
  await article.click()
  await confirmation(page).getByRole('button', { name: '破棄する', exact: true }).click()
  await expect(page).toHaveURL('/articles/new')
  await expect(page.getByRole('textbox', { name: '段落', exact: true })).toHaveValue('')
})

test('空ならリロード確認を出さず、書きかけなら beforeunload で確認する', async ({ page }) => {
  await signUp(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await openArticleEditor(page)
  const dialogs: string[] = []
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type())
    await dialog.accept()
  })
  await page.reload()
  await expect(page.getByRole('textbox', { name: '題名', exact: true })).toBeVisible()
  expect(dialogs).toEqual([])
  await page.getByRole('textbox', { name: '題名', exact: true }).pressSequentially('draft')
  await page.reload()
  await expect(page.getByRole('textbox', { name: '題名', exact: true })).toHaveValue('')
  expect(dialogs).toEqual(['beforeunload'])
})

test('10001文字を送信せず blocks.1 の422を2つ目のブロックに出して文を残す', async ({ page }) => {
  await signUp(page)
  const title = await start(page)
  let sent = 0
  await page.route('**/api/articles', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    sent += 1
    await route.fulfill({
      status: 422,
      json: {
        code: 'VALIDATION_ERROR',
        message: '入力内容を確認してください',
        errors: [{ field: 'blocks.1', message: '2つ目のブロックの誤り' }],
      },
    })
  })
  await page.getByRole('textbox', { name: '段落', exact: true }).fill('あ'.repeat(10001))
  await expect(page.locator('[data-test="body-count"]')).toContainText('10,001')
  await expect(page.locator('[data-test="submit-article"]')).toBeDisabled()
  expect(sent).toBe(0)
  await page.getByRole('textbox', { name: '段落', exact: true }).fill('最初の段落')
  await addBlock(page, 'quote', '残す引用')
  await page.locator('[data-test="submit-article"]').click()
  await confirmation(page).getByRole('button', { name: '公開する', exact: true }).click()
  await expect(blocks(page).nth(1)).toContainText('2つ目のブロックの誤り')
  await expect(blocks(page).first()).not.toContainText('2つ目のブロックの誤り')
  await expect(blocks(page).nth(1).getByRole('textbox', { name: '引用', exact: true })).toHaveValue(
    '残す引用',
  )
  await expect(page.getByRole('textbox', { name: '題名', exact: true })).toHaveValue(title)
  expect(sent).toBe(1)
})
