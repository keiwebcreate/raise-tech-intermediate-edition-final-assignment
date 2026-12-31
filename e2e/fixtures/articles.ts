import { expect, type Locator, type Page } from '@playwright/test'

import { isMobileWidth } from './screen.ts'

export type ArticleBlock =
  | { type: 'heading' | 'paragraph' | 'quote'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; imageKey: string; caption: string }

type ArticleInput = {
  title: string
  blocks: ArticleBlock[]
  headerImageKey?: string | null
  bookId?: number | null
  groupId?: number | null
}

async function csrfHeaders(page: Page) {
  const cookie = (await page.context().cookies('http://localhost:5175')).find(
    (item) => item.name === 'XSRF-TOKEN',
  )
  expect(cookie, 'ログインした画面の CSRF Cookie').toBeDefined()
  return { 'X-CSRF-Token': decodeURIComponent(cookie!.value) }
}

// 読む画面だけの PR では、ログインした人の記事を同じオリジンの API で用意する。
// 呼んだあとは goto または reload で一覧を読み直す。
export async function createArticle(page: Page, input: ArticleInput) {
  const response = await page.request.post('http://localhost:5175/api/articles', {
    headers: await csrfHeaders(page),
    data: { groupId: null, ...input },
  })
  expect(response.status(), await response.text()).toBe(201)
  const saved: { id: number; type: string; article: { title: string } } = await response.json()
  expect(saved.type).toBe('article')
  expect(saved.article.title).toBe(input.title)
  return saved
}

export async function uploadArticleImage(page: Page) {
  const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 280, height: 180 } })
  const response = await page.request.post('http://localhost:5175/api/media/images', {
    headers: await csrfHeaders(page),
    multipart: { file: { name: 'article.png', mimeType: 'image/png', buffer } },
  })
  expect(response.status(), await response.text()).toBe(201)
  const saved: { key: string } = await response.json()
  expect(saved.key).toBeTruthy()
  return saved.key
}

export const articleCard = (page: Page, title: string) =>
  page
    .locator('article')
    .filter({ has: page.locator('[data-test="article-title"]', { hasText: title }) })

export async function openArticle(page: Page, title: string) {
  await articleCard(page, title)
    .getByRole('link', { name: `続きを読む：${title}`, exact: true })
    .click()
  await expect(page).toHaveURL(/\/posts\/\d+$/)
  await expect(page.getByRole('heading', { name: title, exact: true, level: 2 })).toBeVisible()
  return new URL(page.url()).pathname
}

// PC は左メニュー、スマホは引き出しから開く。
export async function openArticleEditor(page: Page) {
  const desktop = page.locator('[data-test="write-article"]')
  // goto 直後はメニューがまだ描画されていないため、isVisible の即時判定で分岐しない。
  if ((page.viewportSize()?.width ?? 1280) >= 768) await desktop.click()
  else {
    await page.getByRole('button', { name: 'メニューを開く', exact: true }).click()
    await page.getByRole('link', { name: '記事を書く', exact: true }).click()
  }
  await expect(page).toHaveURL(/\/articles\/new(?:\?|$)/)
  await expect(page.getByRole('textbox', { name: '題名', exact: true })).toBeVisible()
}

const blockLabels = { heading: '見出し', paragraph: '段落', quote: '引用', list: '箇条書き' }

export async function addBlock(page: Page, type: keyof typeof blockLabels, text: string) {
  await page.locator(`[data-test="add-${type}"]:visible`).last().click()
  const block = page.locator('[data-test="block-editor"]').last()
  await block.getByRole('textbox', { name: blockLabels[type], exact: true }).fill(text)
  return block
}

export async function articleImageFile(page: Page) {
  return {
    name: 'article.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 280, height: 180 } }),
  }
}

export async function addImageBlock(page: Page, caption: string) {
  const file = await articleImageFile(page)
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-test="add-image"]:visible').last().click()
  await (await chooser).setFiles(file)
  const block = page.locator('[data-test="block-editor"]').last()
  await expect(block.locator('img')).toBeVisible()
  await block.getByRole('textbox', { name: '説明', exact: true }).fill(caption)
  return block
}

export async function publishArticle(page: Page) {
  await page.locator('[data-test="submit-article"]').click()
  await page
    .getByRole('dialog', { name: '確認', exact: true })
    .getByRole('button', { name: '公開する', exact: true })
    .click()
  await expect(page).toHaveURL(/\/posts\/\d+$/)
  await expect(page.locator('[data-test="article-body"]')).toBeVisible()
  return new URL(page.url()).pathname
}

export async function saveDraft(page: Page) {
  const reply = page.waitForResponse(
    (response) =>
      /^\/api\/articles\/drafts(?:\/\d+)?$/.test(new URL(response.url()).pathname) &&
      ['POST', 'PATCH'].includes(response.request().method()),
  )
  await page.locator('[data-test="save-draft"]').click()
  expect([200, 201]).toContain((await reply).status())
  await expect(page.getByText('下書きを保存しました', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/articles\/drafts\/\d+\/edit$/)
  await expect(page.locator('[data-test="saved-at"]')).toBeVisible()
  return Number(new URL(page.url()).pathname.split('/')[3])
}

export async function openDrafts(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) < 768) {
    await page.getByRole('button', { name: 'メニューを開く', exact: true }).click()
  }
  await page.getByRole('link', { name: '記事の下書き', exact: true }).click()
  await expect(page).toHaveURL('/articles/drafts')
  await expect(page.locator('[data-test="draft"], [data-test="no-drafts"]').first()).toBeVisible()
}

export async function createDraft(page: Page, input: ArticleInput) {
  const response = await page.request.post('http://localhost:5175/api/articles/drafts', {
    headers: await csrfHeaders(page),
    data: { groupId: null, ...input },
  })
  expect(response.status(), await response.text()).toBe(201)
  const saved: { id: number; title: string; group: { id: number } | null } = await response.json()
  expect(saved.title).toBe(input.title)
  return saved
}

// スマホは、↑ ↓ × を選んだブロックにだけ出す（article.md）。中の欄にフォーカスして選ぶ
// （中央を押すと、画像ブロックでは「画像を変える」に当たる）
export async function selectBlock(block: Locator) {
  await block.getByRole('textbox').focus()
}

// プレビューと下書きの一覧は、スマホでは「…」の中
async function openEditorMenu(page: Page) {
  if (isMobileWidth(page)) await page.locator('[data-test="editor-menu"]').click()
}

export async function togglePreview(page: Page) {
  await openEditorMenu(page)
  await page.locator('[data-test="toggle-preview"]:visible').click()
}

export async function pressDraftList(page: Page) {
  await openEditorMenu(page)
  await page.locator('[data-test="open-drafts"]:visible').click()
}
