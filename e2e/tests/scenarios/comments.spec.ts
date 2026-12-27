import { expect, test, type Locator, type Page } from '@playwright/test'

import { commentBox, commentInput, writeComment } from '../../fixtures/comments.ts'
import { signUpAnother } from '../../fixtures/follows.ts'
import { waitForLikeReply } from '../../fixtures/likes.ts'
import { newText, openPost, postCard, writePost } from '../../fixtures/posts.ts'
import { newUser, signUp } from '../../fixtures/user.ts'

const count = (page: Page, text: string) =>
  postCard(page, text).locator('[data-test="comment-count"]')

// 押せる広さは 24px 以上
async function expectTapHeight(button: Locator) {
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(24)
}

test.describe('コメント', () => {
  test('書いて、いいねして、消すまで（2人）', async ({ page }) => {
    await signUp(page)
    const text = newText()
    await writePost(page, text)
    await expect(count(page, text)).toHaveText('0')
    await expectTapHeight(count(page, text))
    const other = await signUpAnother(page, { ...newUser(), displayName: 'コメントする人' })
    const b = other.page

    // B が詳細でコメントする。吹き出しを押すと入力欄へ
    await b.goto('/')
    const path = await openPost(b, text)
    await expect(b.getByText('まだコメントはありません')).toBeVisible()
    await count(b, text).click()
    await expect(commentInput(b)).toBeFocused()
    const content = newText('E2E のコメント')
    await writeComment(b, content)
    await expect(count(b, text)).toHaveText('1')
    await expect(commentInput(b)).toHaveValue('')
    await b.goto('/')
    await expect(count(b, text)).toHaveText('1')

    // A には「削除」がない。ハートを押す
    await count(page, text).click()
    await expect(page).toHaveURL(path) // 移り終わる前に読み直すと、ホームを読み直してしまう
    await page.reload()
    const forA = commentBox(page, content)
    await expect(forA).toBeVisible()
    await expect(forA.getByRole('button', { name: '削除' })).toHaveCount(0)
    await waitForLikeReply(page, 'PUT', () =>
      forA.getByRole('button', { name: 'いいね', exact: true }).click(),
    )

    // B が読み直すと数が出る。消すと 0 になる
    await b.goto(path)
    const forB = commentBox(b, content)
    await expect(
      forB.getByRole('button', { name: '1人がいいね。いいねしたユーザーを見る' }),
    ).toBeVisible()
    await expectTapHeight(forB.getByRole('button', { name: '削除' }))
    await forB.getByRole('button', { name: '削除' }).click()
    await expect(b.getByText('このコメントを削除しますか？')).toBeVisible()
    await b.getByRole('button', { name: '削除する' }).click()
    await expect(b.getByText('コメントを削除しました')).toBeVisible()
    await expect(b.getByText('まだコメントはありません')).toBeVisible()
    await expect(count(b, text)).toHaveText('0')
    await b.context().close()
  })
})
