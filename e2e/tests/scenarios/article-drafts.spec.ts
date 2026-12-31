import { expect, test, type Page } from '@playwright/test'
import {
  addBlock,
  addImageBlock,
  articleCard,
  articleImageFile,
  createDraft,
  openArticleEditor,
  openDrafts,
  publishArticle,
  saveDraft,
} from '../../fixtures/articles.ts'
import { draftThenLeave } from '../../fixtures/article-drafts.ts'
import { addManualBook, candidate, mockSearch, saveRecord } from '../../fixtures/books.ts'
import { signUpAnother } from '../../fixtures/follows.ts'
import { bookPicker, newText } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

const confirmation = (page: Page) => page.getByRole('dialog', { name: '確認', exact: true })
const titleField = (page: Page) => page.getByRole('textbox', { name: '題名', exact: true })
const paragraph = (page: Page) => page.getByRole('textbox', { name: '段落', exact: true })
const row = (page: Page, id: number) => page.locator(`[data-draft-id="${id}"]`)

async function remove(page: Page, id: number) {
  await row(page, id).locator('[data-test="delete-draft"]').click()
  await confirmation(page).getByRole('button', { name: '削除する', exact: true }).click()
  await expect(row(page, id)).toHaveCount(0)
}

async function readableImages(page: Page, selector: string) {
  const images = page.locator(selector)
  await expect(images).toHaveCount(2)
  for (const image of await images.all()) {
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
  }
}

async function richDraft(page: Page) {
  const user = await signUp(page)
  const book = await addManualBook(page)
  await saveRecord(page, { status: '読みたい' })
  await mockSearch(page, [candidate({ title: book.title, bookId: book.id })])
  await page.goto('/')
  await openArticleEditor(page)
  const title = newText('保存する記事')
  await titleField(page).fill(title)
  await paragraph(page).fill('保存する段落')
  await page.locator('[data-test="attach-book"]').click()
  const picker = bookPicker(page)
  await picker.getByLabel('題名か ISBN で探す').fill(book.title)
  await picker.getByRole('button', { name: '検索', exact: true }).click()
  await picker.getByRole('button', { name: `選ぶ（${book.title}）`, exact: true }).click()
  const file = await articleImageFile(page)
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-test="pick-header-image"]').click()
  await (await chooser).setFiles(file)
  await expect(page.locator('[data-test="remove-header-image"]')).toBeVisible()
  await addBlock(page, 'heading', '下書きの見出し')
  await addBlock(page, 'quote', '下書きの引用')
  await addBlock(page, 'list', '項目ひとつ\n項目ふたつ')
  await addImageBlock(page, '下書きの画像の説明')
  const id = await saveDraft(page)
  return { id, title, book, user }
}

test('5種類・見出し画像・本を保存し、読み直しと一覧から続きを書く', async ({ page }) => {
  test.slow()
  const { id, title, book } = await richDraft(page)
  await page.reload()
  await expect(titleField(page)).toHaveValue(title)
  await expect(page.locator('[data-test="block-editor"]')).toHaveCount(5)
  await expect(page.getByRole('textbox', { name: '見出し', exact: true })).toHaveValue(
    '下書きの見出し',
  )
  await expect(page.getByRole('textbox', { name: '引用', exact: true })).toHaveValue('下書きの引用')
  await expect(page.getByRole('textbox', { name: '箇条書き', exact: true })).toHaveValue(
    '項目ひとつ\n項目ふたつ',
  )
  await expect(page.getByRole('textbox', { name: '説明', exact: true })).toHaveValue(
    '下書きの画像の説明',
  )
  await expect(page.locator('[data-test="attached-book"]')).toContainText(book.title)
  await readableImages(page, 'main img')
  await page.goto('/')
  await openDrafts(page)
  await row(page, id).getByRole('link').click()
  await paragraph(page).fill('続きに直した段落')
  await saveDraft(page)
  await page.reload()
  await expect(paragraph(page)).toHaveValue('続きに直した段落')
  await readableImages(page, 'main img')
})

test('保存後の未保存の直しも含めて公開し、下書き一覧とプロフィールの数から消える', async ({
  page,
}) => {
  test.slow()
  const { title, book, user } = await richDraft(page)
  await page.goto(`/users/${user.username}?tab=articles`)
  await expect(page.locator('[data-test="draft-count"]')).toHaveText('下書き（1件）')
  await page.locator('[data-test="draft-count"]').click()
  await page.locator('[data-test="draft"]').getByRole('link').click()
  await paragraph(page).fill('保存していない最後の直し')
  await publishArticle(page)
  const body = page.locator('[data-test="article-body"]')
  await expect(body.locator('[data-test^="block-"]')).toHaveText([
    '保存していない最後の直し',
    '下書きの見出し',
    '下書きの引用',
    '項目ひとつ項目ふたつ',
    '下書きの画像の説明',
  ])
  await expect(
    articleCard(page, title).getByRole('link', { name: new RegExp(book.title) }),
  ).toBeVisible()
  await readableImages(page, '[data-test="article-image"] img')
  await page.goto(`/users/${user.username}?tab=articles`)
  await expect(articleCard(page, title)).toBeVisible()
  await expect(page.getByRole('link', { name: /^下書き（/ })).toHaveCount(0)
  await openDrafts(page)
  await expect(page.locator('[data-test="no-drafts"]')).toBeVisible()
})

test('N-25 抜けた承認制グループの下書きは保存し直しても警告し、全員への公開をキャンセルできる', async ({
  page,
}) => {
  test.slow()
  const draft = await draftThenLeave(page)
  await paragraph(page).fill('退会したあとに直した秘密の段落')
  const reply = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().endsWith(`/articles/drafts/${draft.id}`),
  )
  await saveDraft(page)
  const saved: { group: { id: number } | null } = await (await reply).json()
  expect(saved.group?.id).toBe(draft.group?.id)
  await page.reload()
  await expect(page.locator('[data-test="place-dropped"]')).toBeVisible()
  await expect(paragraph(page)).toHaveValue('退会したあとに直した秘密の段落')
  let publications = 0
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/articles')
      publications += 1
  })
  await page.locator('[data-test="submit-article"]').click()
  await expect(confirmation(page)).toContainText(`「${draft.name}」には公開できません`)
  await expect(confirmation(page)).toContainText('ログインしている人全員が見られます')
  await confirmation(page).getByRole('button', { name: 'キャンセル', exact: true }).click()
  await expect(confirmation(page)).toBeHidden()
  expect(publications).toBe(0)
  const other = await signUpAnother(page)
  try {
    await expect(other.page.locator('main')).not.toContainText(draft.title)
    await expect(other.page.locator('main')).not.toContainText('退会したあとに直した秘密の段落')
  } finally {
    await other.page.context().close()
  }
})

test('N-24 他人の下書きのURL・一覧・プロフィール・ハッシュタグから内容が漏れない', async ({
  page,
}) => {
  test.slow()
  const owner = await signUp(page)
  const title = newText('本人だけの題名')
  const tag = `draft${Date.now().toString(36)}`
  const secret = newText('本人だけの本文')
  const draft = await createDraft(page, {
    title,
    blocks: [{ type: 'paragraph', text: `${secret} #${tag}` }],
  })
  // 本人に中身が存在することも確かめ、空の応答による偽の成功を避ける。
  await page.goto(`/articles/drafts/${draft.id}/edit`)
  await expect(titleField(page)).toHaveValue(title)
  await expect(paragraph(page)).toHaveValue(`${secret} #${tag}`)
  const other = await signUpAnother(page)
  try {
    const responses: { path: string; status: number; text: string }[] = []
    other.page.on('response', async (response) => {
      if (new URL(response.url()).pathname === `/api/articles/drafts/${draft.id}`) {
        responses.push({
          path: new URL(response.url()).pathname,
          status: response.status(),
          text: await response.text(),
        })
      }
    })
    await other.page.addInitScript(
      ({ title, secret }) => {
        const check = () => {
          const text = document.querySelector('main')?.textContent ?? ''
          if (text.includes(title) || text.includes(secret))
            document.documentElement.dataset.draftLeaked = 'true'
        }
        new MutationObserver(check).observe(document, {
          subtree: true,
          childList: true,
          characterData: true,
        })
      },
      { title, secret },
    )
    await other.page.goto(`/articles/drafts/${draft.id}/edit`)
    await expect(other.page.getByText('この下書きは見つかりません', { exact: true })).toBeVisible()
    await expect(other.page.locator('html')).not.toHaveAttribute('data-draft-leaked', 'true')
    await expect(other.page.locator('main')).not.toContainText(title)
    await expect(other.page.locator('main')).not.toContainText(secret)
    await expect.poll(() => responses.length).toBe(1)
    expect(responses[0]?.status).toBe(404)
    expect(responses[0]?.text).not.toContain(title)
    expect(responses[0]?.text).not.toContain(secret)
    await other.page.goto('/')
    await openDrafts(other.page)
    await expect(other.page.locator('[data-test="no-drafts"]')).toBeVisible()
    await other.page.goto(`/users/${owner.username}?tab=articles`)
    await expect(other.page.getByText('@' + owner.username, { exact: true })).toBeVisible()
    await expect(other.page.getByText('まだ記事がありません', { exact: true })).toBeVisible()
    await expect(other.page.getByRole('link', { name: /^下書き（/ })).toHaveCount(0)
    await expect(other.page.locator('html')).not.toHaveAttribute('data-draft-leaked', 'true')
    await expect(other.page.locator('main')).not.toContainText(title)
    await expect(other.page.locator('main')).not.toContainText(secret)
    await other.page.goto(`/hashtags/${tag}`)
    await expect(
      other.page.getByText(`#${tag} の投稿はまだありません`, { exact: true }),
    ).toBeVisible()
    await expect(other.page.locator('html')).not.toHaveAttribute('data-draft-leaked', 'true')
    await expect(other.page.locator('main')).not.toContainText(title)
    await expect(other.page.locator('main')).not.toContainText(secret)
  } finally {
    await other.page.context().close()
  }
})

test('削除をキャンセルすると残り、削除すると一覧とURLから消える', async ({ page }) => {
  await signUp(page)
  const draft = await createDraft(page, { title: newText('消す下書き'), blocks: [] })
  await openDrafts(page)
  await row(page, draft.id).locator('[data-test="delete-draft"]').click()
  await confirmation(page).getByRole('button', { name: 'キャンセル', exact: true }).click()
  await expect(row(page, draft.id)).toBeVisible()
  await remove(page, draft.id)
  await expect(page.locator('[data-test="no-drafts"]')).toBeVisible()
  await page.goto(`/articles/drafts/${draft.id}/edit`)
  await expect(page.getByText('この下書きは見つかりません', { exact: true })).toBeVisible()
})

test('20件で保存できず、新しいタブで1件消して元のタブで保存できる', async ({ page }) => {
  test.slow()
  await signUp(page)
  const ids: number[] = []
  for (let index = 0; index < 20; index += 1) {
    ids.push((await createDraft(page, { title: newText(`準備${index}`), blocks: [] })).id)
  }
  await openArticleEditor(page)
  const title = newText('21件目の書きかけ')
  await titleField(page).fill(title)
  await paragraph(page).fill('元のタブに残す本文')
  await page.locator('[data-test="save-draft"]').click()
  const link = page.locator('[data-test="open-drafts-tab"]')
  await expect(link).toBeVisible()
  await expect(page.locator('main')).toContainText('20件')
  await expect(page).toHaveURL('/articles/new')
  const popup = page.waitForEvent('popup')
  await link.click()
  const second = await popup
  try {
    await expect(second.locator('[data-test="draft"]')).toHaveCount(20)
    expect(await second.evaluate(() => window.opener === null)).toBe(true)
    await remove(second, ids[0]!)
    await expect(second.locator('[data-test="draft"]')).toHaveCount(19)
    await expect(titleField(page)).toHaveValue(title)
    await saveDraft(page)
    await expect(paragraph(page)).toHaveValue('元のタブに残す本文')
    await page.reload()
    await expect(titleField(page)).toHaveValue(title)
  } finally {
    await second.close()
  }
})

test('保存直後は確認せず離れられ、そのあと入力すると離れる確認が出る', async ({ page }) => {
  await signUp(page)
  await openArticleEditor(page)
  await titleField(page).fill(newText('離れる下書き'))
  const id = await saveDraft(page)
  await page.locator('[data-test="open-drafts"]:visible').click()
  await expect(page).toHaveURL('/articles/drafts')
  await expect(confirmation(page)).toBeHidden()
  await row(page, id).getByRole('link').click()
  await paragraph(page).fill('まだ保存していない追記')
  await page.locator('[data-test="open-drafts"]:visible').click()
  await expect(confirmation(page)).toContainText('保存していない変更があります。破棄しますか？')
  await confirmation(page).getByRole('button', { name: 'キャンセル', exact: true }).click()
  await expect(paragraph(page)).toHaveValue('まだ保存していない追記')
})
