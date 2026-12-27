import { expect, test, type Locator, type Page } from '@playwright/test'

import {
  commentBox,
  commentInput,
  replyInput,
  writeComment,
  writeReply,
} from '../../fixtures/comments.ts'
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

  test('返信して、返信に返信して、消すまで（2人）', async ({ page }) => {
    await signUp(page)
    const text = newText()
    await writePost(page, text)
    const path = await openPost(page, text)
    const first = newText('E2E の元のコメント')
    await writeComment(page, first)
    const other = await signUpAnother(page, { ...newUser(), displayName: '返信する人' })
    const b = other.page

    // B が返信する。すぐ下の欄で書き、返信の並びが開く。コメントへの返信に「返信先」は出ない
    await b.goto(path)
    await commentBox(b, first).getByRole('button', { name: '返信', exact: true }).click()
    await expect(replyInput(b)).toBeFocused()
    await expectTapHeight(commentBox(b, first).getByRole('button', { name: '返信', exact: true }))
    const second = newText('E2E の返信')
    await replyInput(b).fill(second)
    await b.getByRole('button', { name: '返信する', exact: true }).click()
    await expect(commentBox(b, second)).toBeVisible()
    await expect(replyInput(b)).toHaveCount(0)
    await expect(commentBox(b, second)).not.toContainText('返信先')

    // 書きかけで Esc。やめれば残り、破棄すれば閉じて「返信」へ戻る
    const button = commentBox(b, second).getByRole('button', { name: '返信', exact: true })
    await button.click()
    await replyInput(b).fill('書きかけ')
    await replyInput(b).press('Escape')
    await expect(b.getByText('編集内容を破棄しますか？')).toBeVisible()
    await b.getByRole('dialog').getByRole('button', { name: 'キャンセル' }).click()
    await expect(replyInput(b)).toHaveValue('書きかけ')
    await expect(replyInput(b)).toBeFocused()
    await replyInput(b).press('Escape')
    await b.getByRole('button', { name: '破棄する' }).click()
    await expect(replyInput(b)).toHaveCount(0)
    await expect(button).toBeFocused()

    // A がその返信に返信すると「返信先：@B」が出る
    await page.reload()
    await page.getByRole('button', { name: '返信を表示（1件）' }).click()
    const third = newText('E2E の返信への返信')
    await writeReply(page, second, third)
    await expect(commentBox(page, third)).toContainText(`返信先：@${other.user.username}`)

    // 読み直すと閉じていて、数が出る。B が自分の返信を消すと、下の A の返信も消える
    await b.reload()
    await expect(commentBox(b, second)).toHaveCount(0)
    await b.getByRole('button', { name: '返信を表示（2件）' }).click()
    await expect(commentBox(b, third)).toBeVisible()
    await commentBox(b, second).getByRole('button', { name: '削除' }).click()
    await expect(
      b.getByText('このコメントを削除しますか？ このコメントへの返信も消えます'),
    ).toBeVisible()
    await b.getByRole('button', { name: '削除する' }).click()
    await expect(b.getByText('コメントを削除しました')).toBeVisible()
    await expect(commentBox(b, second)).toHaveCount(0)
    await expect(commentBox(b, third)).toHaveCount(0)
    await expect(
      commentBox(b, first).getByRole('button', { name: '返信', exact: true }),
    ).toBeVisible()
    await expect(b.getByRole('button', { name: /返信を(表示|隠す)/ })).toHaveCount(0)
    await b.context().close()
  })
})
