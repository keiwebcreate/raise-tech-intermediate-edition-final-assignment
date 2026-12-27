import { expect, test } from '@playwright/test'

import { followButton, signUpAnother, waitForFollowReply } from '../../fixtures/follows.ts'
import { heart, like, likeCount, likedUsers, waitForLikeReply } from '../../fixtures/likes.ts'
import { newText, writePost } from '../../fixtures/posts.ts'
import { newUser, signUp } from '../../fixtures/user.ts'

test.describe('投稿へのいいね', () => {
  test('いいねすると数が増え、一覧からフォローして、プロフィールへ移れる', async ({ page }) => {
    await signUp(page)
    const text = newText()
    await writePost(page, text)
    const other = await signUpAnother(page, { ...newUser(), displayName: 'いいねする人' })
    const b = other.page

    await b.goto('/')
    await expect(heart(b, text)).toHaveAttribute('aria-pressed', 'false')
    await like(b, text)
    await expect(heart(b, text)).toHaveAttribute('aria-pressed', 'true')
    await expect(likeCount(b, text, 1)).toBeVisible()
    await b.reload()
    await expect(heart(b, text)).toHaveAttribute('aria-pressed', 'true')
    await expect(likeCount(b, text, 1)).toBeVisible()
    await b.context().close()

    await page.reload()
    await expect(heart(page, text)).toHaveAttribute('aria-pressed', 'false')
    await likeCount(page, text, 1).click()
    const dialog = likedUsers(page)
    await expect(dialog.getByText('いいねする人')).toBeVisible()
    await waitForFollowReply(page, 'PUT', () =>
      followButton(page, 'フォローする', other.user.username).click(),
    )
    await expect(followButton(page, 'フォロー中', other.user.username)).toBeVisible()

    // 解除の確認を Esc で閉じても、一覧は閉じない
    await followButton(page, 'フォロー中', other.user.username).click()
    const confirm = page.getByText(`@${other.user.username} さんのフォローを解除しますか？`)
    await expect(confirm).toBeVisible()
    // 開ききる（フォーカスが移る）前の Esc は、下の一覧に届いてしまうので、待ってから押す
    await expect(page.getByRole('dialog', { name: '確認' }).locator(':focus')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(confirm).toBeHidden()
    await expect(dialog).toBeVisible()

    await dialog.getByRole('link', { name: 'いいねする人' }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(`/users/${other.user.username}`)
  })

  test('続けて押しても、最後に押したとおりになる', async ({ page }) => {
    await signUp(page)
    const text = newText()
    await writePost(page, text)

    // 返事を遅らせて、送っている間に押す
    await page.route('**/like', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      await route.continue()
    })
    await waitForLikeReply(page, 'PUT', async () => {
      for (let pressed = 0; pressed < 3; pressed += 1) await heart(page, text).click()
    })
    await page.unroute('**/like')

    await page.reload()
    await expect(heart(page, text)).toHaveAttribute('aria-pressed', 'true')
    await expect(likeCount(page, text, 1)).toBeVisible()

    await waitForLikeReply(page, 'DELETE', () => heart(page, text).click())
    await expect(likeCount(page, text, 1)).toBeHidden()
    await page.reload()
    await expect(heart(page, text)).toHaveAttribute('aria-pressed', 'false')
    await expect(likeCount(page, text, 1)).toBeHidden()

    // 届かないときは、元に戻して知らせる
    await page.route('**/like', (route) => route.abort())
    await heart(page, text).click()
    await expect(page.getByText('いいねに失敗しました')).toBeVisible()
    await expect(heart(page, text)).toHaveAttribute('aria-pressed', 'false')
  })
})
