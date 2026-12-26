import type { Page } from '@playwright/test'

// アクセシビリティ・横幅のテストで見る画面。画面を作るたびに、ここに足す
// open：画面を開き、中身が出るまで待つ
export type TargetPage = { name: string; open: (page: Page) => Promise<void> }

export const TARGET_PAGES: TargetPage[] = [
  {
    name: 'ホーム',
    open: async (page) => {
      await page.goto('/')
      await page.getByRole('heading', { name: 'ほんとも' }).waitFor()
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
