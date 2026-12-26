import type { Page } from '@playwright/test'

import { signUp } from '../../fixtures/user.ts'

// アクセシビリティ・横幅のテストで見る画面。画面を作るたびに、ここに足す
// open：画面を開き、中身が出るまで待つ
export type TargetPage = { name: string; open: (page: Page) => Promise<void> }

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
    name: '見つからない画面',
    open: async (page) => {
      await page.goto('/no-such-page')
      await page.getByRole('link', { name: 'ホームへ戻る' }).waitFor()
    },
  },
]
