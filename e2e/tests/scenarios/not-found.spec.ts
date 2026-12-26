import { expect, test, type Page } from '@playwright/test'

import { expectHome, signUp } from '../../fixtures/user.ts'

// 見つからない画面（S-19）。ログインしていなくても開ける
async function goHomeFromNotFound(page: Page) {
  await page.goto('/no-such-page')
  await expect(page.getByText('ページが見つかりません')).toBeVisible()
  await page.getByRole('link', { name: 'ホームへ戻る' }).click()
}

test('ログインしていないと、「ホームへ戻る」の先はログイン画面', async ({ page }) => {
  await goHomeFromNotFound(page)

  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('heading', { name: 'ログイン' })).toBeVisible()
})

test('ログインしていると、「ホームへ戻る」の先はホーム', async ({ page }) => {
  await signUp(page)

  await goHomeFromNotFound(page)

  await expect(page).toHaveURL('/')
  await expectHome(page)
})
