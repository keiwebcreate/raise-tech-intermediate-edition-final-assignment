import { expect, type Page } from '@playwright/test'

import { postCard } from './posts.ts'

// DB はほかのテストと共用なので、本文で投稿を探し、そのカードの中のボタンだけを押す
export const heart = (page: Page, text: string) =>
  postCard(page, text).getByRole('button', { name: 'いいね', exact: true })

export const likeCount = (page: Page, text: string, count: number) =>
  postCard(page, text).getByRole('button', { name: `${count}人がいいね。いいねしたユーザーを見る` })

export const likedUsers = (page: Page) => page.getByRole('dialog', { name: 'いいねしたユーザー' })

// サーバーの返事まで待つ（直後に読み直しても、結果が変わらないように）
export async function waitForLikeReply(
  page: Page,
  method: 'PUT' | 'DELETE',
  press: () => Promise<void>,
) {
  const reply = page.waitForResponse(
    (response) => response.url().endsWith('/like') && response.request().method() === method,
  )
  await press()
  expect((await reply).ok()).toBe(true)
}

export async function like(page: Page, text: string) {
  await waitForLikeReply(page, 'PUT', () => heart(page, text).click())
}
