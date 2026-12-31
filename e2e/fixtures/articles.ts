import { expect, type Page } from '@playwright/test'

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
