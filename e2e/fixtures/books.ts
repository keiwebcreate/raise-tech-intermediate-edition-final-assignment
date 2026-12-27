import { expect, type Page } from '@playwright/test'

// E2E は本物の NDL サーチを呼ばない。検索の API は、画面を開く前に必ず差し替える
const SEARCH_URL = /\/api\/books\/search/

export type Candidate = {
  ndlId: string
  isbn13: string | null
  title: string
  authors: string | null
  publisher: string | null
  publishedYear: number | null
  bookId: number | null
  myStatus: string | null
}

export async function mockSearch(page: Page, items: Candidate[]) {
  await page.route(SEARCH_URL, (route) => route.fulfill({ json: { items, nextCursor: null } }))
}

export async function mockSearchUnavailable(page: Page) {
  await page.route(SEARCH_URL, (route) =>
    route.fulfill({
      status: 503,
      json: {
        code: 'BOOK_SEARCH_UNAVAILABLE',
        message: '今は本を探せません。時間をおいて再度お試しください',
        errors: [],
      },
    }),
  )
}

export function candidate(values: Partial<Candidate> = {}): Candidate {
  return {
    ndlId: 'e2e-1',
    isbn13: null,
    title: '愚かな薔薇 上',
    authors: '恩田 陸',
    publisher: '徳間書店',
    publishedYear: 2024,
    bookId: null,
    myStatus: null,
    ...values,
  }
}

// DB は消さないので、本の題名はテストのたびに変える
export function newTitle(prefix = 'E2E の本') {
  return `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
}

export const shelfDialog = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '保存する' }) })

// 手入力で本を作り、本棚の記録のモーダルが開いたところで止める。返すのは本の ID
export async function addManualBook(page: Page, title = newTitle()) {
  await mockSearch(page, [])
  await page.goto('/search?tab=books')
  await page.getByRole('button', { name: '見つからないときは手で入れる' }).click()
  await page.getByLabel('題名', { exact: true }).fill(title)
  const created = page.waitForResponse(
    (response) => response.url().endsWith('/api/books') && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '入れる', exact: true }).click()
  const { id } = (await (await created).json()) as { id: number }
  await expect(shelfDialog(page)).toBeVisible()
  return { id, title }
}

// 開いているモーダルで表紙を付ける（送り終わるまで待つ）。画像は、画面の一部を撮った PNG
export async function attachCover(page: Page) {
  const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 300 } })
  const dialog = shelfDialog(page)
  await dialog
    .getByLabel('表紙の画像')
    .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer })
  await expect(dialog.getByRole('button', { name: '表紙を変える' })).toBeVisible()
}

// 読了にしたときの投稿のおすすめ（BK-05）
export const readSuggestion = (page: Page) =>
  page.getByRole('dialog').filter({ hasText: '読み終えた感想を投稿しますか？' })

type Record = {
  status: '読みたい' | '読書中' | '読了'
  stars?: number
  review?: string
  onlyMe?: boolean
  suggestion?: '投稿する' | 'あとで' // 読了にしたときに出る問いに、どちらを押すか
}

// 開いているモーダルに入力して、保存する。
// 「読了」は、読了に変える保存（新しい記録・読書中などから）に使う。もともと読了の記録では問いが出ない
export async function saveRecord(
  page: Page,
  { status, stars, review, onlyMe, suggestion = 'あとで' }: Record,
) {
  const dialog = shelfDialog(page)
  await dialog.getByRole('radio', { name: status }).check()
  // 星のラジオボタンは画面に見えない形なので、キーボードで選ぶ
  if (stars) await dialog.getByRole('radio', { name: `星${stars}` }).press('Space')
  if (review !== undefined) await dialog.getByLabel('感想').first().fill(review)
  if (onlyMe) await dialog.getByRole('radio', { name: '自分だけ' }).check()
  await dialog.getByRole('button', { name: '保存する' }).click()
  await expect(dialog).toBeHidden()
  if (status !== '読了') return
  const question = readSuggestion(page)
  await question.getByRole('button', { name: suggestion }).click()
  await expect(question).toBeHidden()
}
