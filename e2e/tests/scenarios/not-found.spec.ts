import { expect, test } from '@playwright/test'

// 見つからない画面（S-19）
test('ない URL を開くと「ページが見つかりません」が出て、ホームへ戻れる', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page.getByText('ページが見つかりません')).toBeVisible()

  await page.getByRole('link', { name: 'ホームへ戻る' }).click()

  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'ほんとも' })).toBeVisible()
})
