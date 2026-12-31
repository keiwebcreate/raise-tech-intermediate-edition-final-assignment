import { expect, test } from '@playwright/test'

import {
  articleCard,
  createArticle,
  openArticle,
  uploadArticleImage,
} from '../../fixtures/articles.ts'
import { addManualBook, saveRecord } from '../../fixtures/books.ts'
import { commentBox, writeComment } from '../../fixtures/comments.ts'
import { signUpAnother } from '../../fixtures/follows.ts'
import { createGroup, newWord, pressGroupAction } from '../../fixtures/groups.ts'
import { like, likeCount } from '../../fixtures/likes.ts'
import { imageViewer, newText, openMenu, postCard, writePost } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

test('一覧から記事の全文・5種類のブロックと本を読み、画像を拡大していいねとコメントをする', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, { status: '読みたい' })
  const header = await uploadArticleImage(page)
  const image = await uploadArticleImage(page)
  const title = newText('全文を読む記事')
  await createArticle(page, {
    title,
    headerImageKey: header,
    bookId: book.id,
    blocks: [
      { type: 'heading', text: '読書の見出し' },
      { type: 'paragraph', text: '段落の一行目\n二行目' },
      { type: 'quote', text: '引用した言葉' },
      { type: 'list', items: ['最初の項目', '次の項目'] },
      { type: 'image', imageKey: image, caption: '本文の画像の説明' },
    ],
  })
  await page.goto('/')
  const card = articleCard(page, title)
  await expect(card.locator('[data-test="article-card"]')).toBeVisible()
  await expect(card.locator('[data-test="content"]')).toHaveCount(0)
  await expect
    .poll(() =>
      card
        .locator('[data-test="article-card"] img')
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0)
  await openArticle(page, title)
  const body = card.locator('[data-test="article-body"]')
  await expect(body.locator('[data-test^="block-"]')).toHaveCount(5)
  expect(
    await body
      .locator('[data-test^="block-"]')
      .evaluateAll((blocks) => blocks.map((block) => block.tagName)),
  ).toEqual(['H3', 'P', 'BLOCKQUOTE', 'UL', 'FIGURE'])
  await expect(body.getByRole('heading', { level: 3 })).toHaveText('読書の見出し')
  await expect(body.locator('p')).toHaveText('段落の一行目\n二行目')
  await expect(body.locator('blockquote')).toHaveText('引用した言葉')
  await expect(body.locator('li')).toHaveText(['最初の項目', '次の項目'])
  await expect(body.locator('figcaption')).toHaveText('本文の画像の説明')
  await expect(card.getByRole('link', { name: new RegExp(book.title) })).toBeVisible()
  const images = card.locator('[data-test="article-image"] img')
  await expect(images).toHaveCount(2)
  for (const img of await images.all()) {
    await expect
      .poll(() => img.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0)
  }
  const sources = await images.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLImageElement).src),
  )
  const trigger = card.getByRole('button', { name: '画像1', exact: true })
  await trigger.click()
  await expect(imageViewer(page).locator('img.large')).toHaveAttribute('src', sources[0]!)
  await page.keyboard.press('ArrowRight')
  await expect(imageViewer(page).locator('img.large')).toHaveAttribute('src', sources[1]!)
  await imageViewer(page).getByRole('button', { name: '閉じる', exact: true }).click()
  await expect(imageViewer(page)).toBeHidden()
  await expect(trigger).toBeFocused()
  await like(page, title)
  await expect(likeCount(page, title, 1)).toBeVisible()
  const comment = newText('記事へのコメント')
  await writeComment(page, comment)
  await expect(commentBox(page, comment)).toBeVisible()
  await page.reload()
  await expect(likeCount(page, title, 1)).toBeVisible()
  await expect(commentBox(page, comment)).toBeVisible()
})

test('段落のハッシュタグで記事を探せて、書き出しは非リンクで見出しだけのタグには出ない', async ({
  page,
}) => {
  await signUp(page)
  const tag = newWord()
  const headingTag = newWord()
  const title = newText('ハッシュタグの記事')
  const saved = await createArticle(page, {
    title,
    blocks: [
      { type: 'heading', text: `見出し #${headingTag}` },
      { type: 'paragraph', text: `書き出し #${tag}` },
    ],
  })
  await page.goto('/')
  const excerpt = articleCard(page, title).locator('[data-test="article-excerpt"]')
  await expect(excerpt).toContainText(`#${tag}`)
  await expect(excerpt.locator('a')).toHaveCount(0)
  await openArticle(page, title)
  await expect(page.locator('[data-test="block-heading"] a')).toHaveCount(0)
  await page
    .locator('[data-test="block-paragraph"]')
    .getByRole('link', { name: `#${tag}`, exact: true })
    .click()
  await expect(page).toHaveURL(`/hashtags/${tag}`)
  await expect(articleCard(page, title)).toBeVisible()
  await expect(articleCard(page, title).locator('[data-test="read-more"]')).toHaveAttribute(
    'href',
    `/posts/${saved.id}`,
  )
  await page.goto(`/hashtags/${headingTag}`)
  await expect(
    page.getByText(`#${headingTag} の投稿はまだありません`, { exact: true }),
  ).toBeVisible()
  await expect(articleCard(page, title)).toHaveCount(0)
})

test('プロフィールの記事タブは通常投稿と分かれ、再読み込みでも維持し、0件の文言を出す', async ({
  page,
}) => {
  test.slow()
  const user = await signUp(page)
  const normal = newText('通常投稿')
  const title = newText('プロフィールの記事')
  await writePost(page, normal)
  await createArticle(page, { title, blocks: [{ type: 'paragraph', text: '記事の本文' }] })
  await page.goto(`/users/${user.username}`)
  await expect(postCard(page, normal)).toBeVisible()
  await page.getByRole('tab', { name: '記事', exact: true }).click()
  await expect(page).toHaveURL(`/users/${user.username}?tab=articles`)
  await expect(articleCard(page, title)).toBeVisible()
  await expect(postCard(page, normal)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('tab', { name: '記事', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(articleCard(page, title)).toBeVisible()
  await expect(postCard(page, normal)).toHaveCount(0)
  const other = await signUpAnother(page)
  try {
    await page.goto(`/users/${other.user.username}?tab=articles`)
    await expect(page.getByText('まだ記事がありません', { exact: true })).toBeVisible()
    await expect(articleCard(page, title)).toHaveCount(0)
  } finally {
    await other.page.context().close()
  }
})

test('記事を詳細から消すと確認文と完了文が出て、戻った一覧にも残らない', async ({ page }) => {
  await signUp(page)
  const title = newText('削除する記事')
  await createArticle(page, { title, blocks: [{ type: 'paragraph', text: '消す本文' }] })
  await page.goto('/')
  await openArticle(page, title)
  await openMenu(page, title, '削除')
  const dialog = page.getByRole('dialog', { name: '確認', exact: true })
  await expect(dialog).toContainText('この記事を削除しますか？ コメントといいねも消えます')
  await dialog.getByRole('button', { name: '削除する', exact: true }).click()
  await expect(page.getByText('記事を削除しました', { exact: true })).toBeVisible()
  await expect(page).toHaveURL('/')
  await expect(articleCard(page, title)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'ホーム', exact: true })).toBeVisible()
  await expect(articleCard(page, title)).toHaveCount(0)
})

test('承認制グループの記事はメンバーに見え、非メンバーのプロフィールと直URLには漏れない（N-25）', async ({
  page,
}) => {
  test.slow()
  const owner = await signUp(page)
  const group = await createGroup(page, { name: `${newWord()}承認制`, policy: 'approval' })
  const title = newText('承認制の限定記事')
  const secret = newText('限定本文')
  const saved = await createArticle(page, {
    title,
    groupId: group.id,
    blocks: [{ type: 'paragraph', text: secret }],
  })
  const member = await signUpAnother(page)
  const outsider = await signUpAnother(page)
  try {
    await member.page.goto(group.path)
    await pressGroupAction(member.page, '参加を申請する')
    await page.goto(`${group.path}/settings`)
    await page
      .getByRole('button', { name: `承認する（@${member.user.username}）`, exact: true })
      .click()
    await expect(
      page.getByText(`${member.user.displayName}さんの参加を承認しました`, { exact: true }),
    ).toBeVisible()
    await member.page.goto(group.path)
    await expect(articleCard(member.page, title)).toBeVisible()
    await openArticle(member.page, title)
    await expect(member.page.locator('[data-test="article-body"]')).toContainText(secret)
    await member.page.goto('/')
    await member.page.getByRole('tab', { name: 'グループ', exact: true }).click()
    await expect(articleCard(member.page, title)).toBeVisible()
    await member.page.goto(`/users/${owner.username}?tab=articles`)
    await expect(articleCard(member.page, title)).toBeVisible()
    const profileReply = outsider.page.waitForResponse(
      (response) => new URL(response.url()).pathname === `/api/users/${owner.username}/articles`,
    )
    await outsider.page.goto(`/users/${owner.username}?tab=articles`)
    const response = await profileReply
    expect(response.status()).toBe(200)
    const body: { items: { id: number }[]; nextCursor: string | null } = await response.json()
    expect(body.items).toEqual([])
    await expect(outsider.page.getByText('まだ記事がありません', { exact: true })).toBeVisible()
    await expect(articleCard(outsider.page, title)).toHaveCount(0)
    const detailReply = outsider.page.waitForResponse(
      (reply) => new URL(reply.url()).pathname === `/api/posts/${saved.id}`,
    )
    await outsider.page.goto(`/posts/${saved.id}`)
    const missing = await detailReply
    expect(missing.status()).toBe(404)
    expect(await missing.text()).not.toContain(secret)
    await expect(outsider.page.getByText('この投稿は見つかりません', { exact: true })).toBeVisible()
    await expect(outsider.page.locator('body')).not.toContainText(title)
    await expect(outsider.page.locator('body')).not.toContainText(secret)
  } finally {
    await member.page.context().close()
    await outsider.page.context().close()
  }
})
