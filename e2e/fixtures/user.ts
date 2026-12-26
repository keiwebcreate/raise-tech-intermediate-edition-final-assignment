import { expect, type Page } from '@playwright/test'

// E2E の DB だけで使う、テスト用の値
export const PASSWORD = 'e2e-password-1'

export type TestUser = { email: string; username: string; displayName: string }

// DB は消さないので、テストのたびに重ならない名前を作る（ユーザー名は15文字まで）
export function newUser(): TestUser {
  const time = Date.now().toString(36).slice(-7)
  const random = Math.random().toString(36).slice(2, 5)
  const username = `e2e_${time}${random}`
  return { email: `${username}@example.com`, username, displayName: 'テスト利用者' }
}

export async function fillSignup(page: Page, user: TestUser) {
  await page.getByLabel('メールアドレス').fill(user.email)
  await page.getByLabel('ユーザー名').fill(user.username)
  await page.getByLabel('表示名').fill(user.displayName)
  await page.getByLabel('パスワード', { exact: true }).fill(PASSWORD)
  await page.getByLabel('パスワード（確認）').fill(PASSWORD)
  await page.getByRole('button', { name: '登録する' }).click()
}

export async function expectHome(page: Page) {
  await expect(page.getByRole('heading', { name: 'ホーム', exact: true })).toBeVisible()
}

// 画面から新規登録して、ホームまで進む
export async function signUp(page: Page, user = newUser()) {
  await page.goto('/signup')
  await fillSignup(page, user)
  await expectHome(page)
  return user
}

export async function fillLogin(page: Page, user: TestUser, password = PASSWORD) {
  await page.getByLabel('メールアドレス').fill(user.email)
  await page.getByLabel('パスワード', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'ログイン', exact: true }).click()
}

// 画面の幅で、開くボタンが違う（スマホは引き出し）
export async function logout(page: Page) {
  await page.getByRole('button', { name: /メニューを開く|アカウントのメニュー/ }).click()
  await page.getByRole('button', { name: 'ログアウト' }).click()
  await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()
}
