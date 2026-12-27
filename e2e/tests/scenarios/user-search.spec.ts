import { expect, test } from '@playwright/test'

import { candidate, mockSearch } from '../../fixtures/books.ts'
import { followButton, signUpAnother, waitForFollowReply } from '../../fixtures/follows.ts'
import { newUser, signUp } from '../../fixtures/user.ts'

// ユーザー検索（US-01・US-02。docs/features/user-search.md 4章）

test('名前の一部を打つだけで人を探し、フォローして、「戻る」で同じ結果に戻る', async ({ page }) => {
  // DB はほかのテストと共用なので、毎回違う表示名にする
  const account = newUser()
  const name = `検索される${account.username}`
  const other = await signUpAnother(page, { ...account, displayName: name })
  await other.page.context().close()
  await signUp(page)
  // 本の検索は、本物の NDL を呼ばない
  await mockSearch(page, [candidate()])
  let bookSearches = 0
  page.on('request', (request) => {
    if (request.url().includes('/api/books/search')) bookSearches += 1
  })

  await page.getByRole('link', { name: '検索' }).click()
  await page.getByRole('tab', { name: 'ユーザー' }).click()
  await page.getByLabel('ユーザー名か名前で探す').fill(account.username)

  // ボタンも Enter も押さない
  const row = page.getByRole('listitem').filter({ hasText: `@${account.username}` })
  await expect(row).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/search\\?tab=users&q=${account.username}$`))
  await waitForFollowReply(page, 'PUT', () =>
    followButton(page, 'フォローする', account.username).click(),
  )

  await row.getByRole('link', { name }).click()
  await expect(page).toHaveURL(new RegExp(`/users/${account.username}$`))
  await expect(followButton(page, 'フォロー中', account.username)).toBeVisible()
  await page.getByRole('button', { name: '戻る' }).click()
  await expect(followButton(page, 'フォロー中', account.username)).toBeVisible()

  // 「本」タブに移っても、ユーザーの言葉で本を探さない
  await page.getByRole('tab', { name: '本' }).click()
  await expect(page.getByLabel('題名か ISBN で探す')).toHaveValue('')
  await page.getByRole('tab', { name: 'ユーザー' }).click()
  await expect(page.getByLabel('ユーザー名か名前で探す')).toHaveValue(account.username)
  await expect(row).toBeVisible()
  expect(bookSearches).toBe(0)
})
