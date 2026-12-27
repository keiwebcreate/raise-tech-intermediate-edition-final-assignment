import { expect, type Page } from '@playwright/test'

import { newUser, signUp, type TestUser } from './user.ts'

// もう1人を、別のブラウザの箱（Cookie が分かれる）で新規登録する。使い終わったら page.context().close()
export async function signUpAnother(
  page: Page,
  user: TestUser = newUser(),
): Promise<{ page: Page; user: TestUser }> {
  const other = await (await page.context().browser()!.newContext()).newPage()
  await signUp(other, user)
  return { page: other, user }
}

// 同じ文字のボタンが並ぶので、相手の名前まで入った読み上げの名前で探す
export const followButton = (
  page: Page,
  label: 'フォローする' | 'フォローバック' | 'フォロー中',
  username: string,
) => page.getByRole('button', { name: `${label}（@${username}）` })

// サーバーの返事まで待つ（直後に読み直しても、結果が変わらないように）
export async function waitForFollowReply(
  page: Page,
  method: 'PUT' | 'DELETE',
  press: () => Promise<void>,
) {
  const reply = page.waitForResponse(
    (response) => response.url().endsWith('/follow') && response.request().method() === method,
  )
  await press()
  expect((await reply).ok()).toBe(true)
}

// プロフィールを開いてフォローする
export async function follow(page: Page, username: string) {
  await page.goto(`/users/${username}`)
  await waitForFollowReply(page, 'PUT', () => followButton(page, 'フォローする', username).click())
}

export async function unfollow(page: Page, username: string) {
  await followButton(page, 'フォロー中', username).click()
  await expect(page.getByText(`@${username} さんのフォローを解除しますか？`)).toBeVisible()
  await waitForFollowReply(page, 'DELETE', () =>
    page.getByRole('button', { name: '解除する' }).click(),
  )
}
