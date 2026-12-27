import type { Page } from '@playwright/test'

import {
  addManualBook,
  attachCover,
  candidate,
  mockSearch,
  newTitle,
  saveRecord,
} from '../../fixtures/books.ts'
import { composeDialog, newText, openCompose, openPost, writePost } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

// アクセシビリティ・横幅のテストで見る画面。画面を作るたびに、ここに足す
// open：画面を開き、中身が出るまで待つ
export type TargetPage = { name: string; open: (page: Page) => Promise<void> }

// 長い題名と感想と表紙を持つ記録を1つ作り、本の ID と利用者を返す（はみ出しも確かめられるように）
async function withRecord(page: Page) {
  const user = await signUp(page)
  const title = newTitle('とても長い題名の本ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ')
  const book = await addManualBook(page, title)
  await attachCover(page)
  await saveRecord(page, {
    status: '読了',
    stars: 4,
    review: '長い感想です。'.repeat(20),
    onlyMe: false,
  })
  return { user, book }
}

// はみ出しを確かめるための、長い英字の本文（毎回違う言葉で探せるようにする）
const longText = () => newText(`長い本文${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.repeat(4)}`)

export const TARGET_PAGES: TargetPage[] = [
  {
    name: 'ログイン',
    open: async (page) => {
      await page.goto('/login')
      await page.getByRole('heading', { name: 'ログイン' }).waitFor()
    },
  },
  {
    name: '新規登録',
    open: async (page) => {
      await page.goto('/signup')
      await page.getByRole('heading', { name: '新規登録' }).waitFor()
    },
  },
  {
    name: 'ホーム',
    open: async (page) => {
      await signUp(page) // ログインしないと開けないので、新規登録して入る
    },
  },
  {
    name: 'ホーム（投稿あり）',
    open: async (page) => {
      await signUp(page)
      await writePost(page, longText())
    },
  },
  {
    name: '投稿の詳細',
    open: async (page) => {
      await signUp(page)
      const text = longText()
      await writePost(page, text)
      await openPost(page, text)
    },
  },
  {
    name: '投稿のモーダル',
    open: async (page) => {
      await signUp(page)
      await openCompose(page)
      await composeDialog(page).getByRole('textbox', { name: '本文' }).fill(longText())
    },
  },
  {
    name: '見つからない画面',
    open: async (page) => {
      await page.goto('/no-such-page')
      await page.getByRole('link', { name: 'ホームへ戻る' }).waitFor()
    },
  },
  {
    name: '検索（結果あり）',
    open: async (page) => {
      await signUp(page)
      await mockSearch(page, [
        candidate({ myStatus: 'reading', bookId: 1 }),
        candidate({ ndlId: 'e2e-2' }),
      ])
      await page.goto('/search?tab=books&q=%E8%96%94')
      await page.getByText('出典：国立国会図書館書誌データ').waitFor()
    },
  },
  {
    name: '検索（手入力を開いた形）',
    open: async (page) => {
      await signUp(page)
      await page.goto('/search?tab=books')
      await page.getByRole('button', { name: '見つからないときは手で入れる' }).click()
      await page.getByLabel('題名', { exact: true }).waitFor()
    },
  },
  {
    name: '本のページ',
    open: async (page) => {
      const { book } = await withRecord(page)
      await page.goto(`/books/${book.id}`)
      await page.getByText('★4.0（1人）').waitFor()
    },
  },
  {
    name: 'プロフィール',
    open: async (page) => {
      const { user, book } = await withRecord(page)
      await page.goto(`/users/${user.username}`)
      await page.getByRole('button', { name: book.title }).waitFor()
    },
  },
  {
    name: '本棚の記録のモーダル',
    open: async (page) => {
      const { book } = await withRecord(page)
      await page.goto(`/books/${book.id}`)
      await page.getByRole('button', { name: '本棚の記録：読了' }).click()
      await page.getByRole('button', { name: '保存する' }).waitFor()
    },
  },
]
