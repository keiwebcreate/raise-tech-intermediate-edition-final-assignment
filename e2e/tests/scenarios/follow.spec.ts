import { expect, test } from '@playwright/test'

import {
  follow,
  followButton,
  signUpAnother,
  unfollow,
  waitForFollowReply,
} from '../../fixtures/follows.ts'
import { newText, openPost, postCard, writePost } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

// フォローと「フォロー中」タブ（FL-01〜FL-04・TL-02。docs/features/profile.md 4章・timeline.md）

test('フォローしてフォローバックし、解除する', async ({ page }) => {
  const me = await signUp(page)
  const { page: other, user } = await signUpAnother(page)

  await follow(page, user.username)
  await expect(followButton(page, 'フォロー中', user.username)).toBeVisible()
  await expect(page.getByRole('link', { name: '1 フォロワー' })).toBeVisible()

  await other.goto(`/users/${me.username}`)
  await expect(other.getByText('フォローされています')).toBeVisible()
  await waitForFollowReply(other, 'PUT', () =>
    followButton(other, 'フォローバック', me.username).click(),
  )
  await expect(followButton(other, 'フォロー中', me.username)).toBeVisible()

  await unfollow(page, user.username)
  await page.reload()

  // 相手は自分をフォローしたままなので「フォローバック」
  await expect(followButton(page, 'フォローバック', user.username)).toBeVisible()
  await expect(page.getByRole('link', { name: '0 フォロワー' })).toBeVisible()
  await other.context().close()
})

test('フォローの一覧で解除しても行は残り、「←」1回でプロフィールに戻る', async ({ page }) => {
  const me = await signUp(page)
  const { page: other, user } = await signUpAnother(page)
  await follow(page, user.username)

  await other.goto(`/users/${user.username}/followers`)
  await expect(followButton(other, 'フォローバック', me.username)).toBeVisible()

  await page.goto(`/users/${me.username}`)
  await page.getByRole('link', { name: '1 フォロー', exact: true }).click()
  await expect(page.getByRole('heading', { name: `@${me.username}` })).toBeVisible()
  await expect(followButton(page, 'フォロー中', user.username)).toBeVisible()

  await page.getByRole('tab', { name: 'フォロワー' }).click()
  await expect(page.getByText('まだフォロワーはいません')).toBeVisible()
  await page.getByRole('tab', { name: 'フォロー中' }).click()

  await unfollow(page, user.username)
  await expect(followButton(page, 'フォローする', user.username)).toBeVisible()

  await page.getByRole('button', { name: '戻る' }).click()
  await expect(page).toHaveURL(new RegExp(`/users/${me.username}$`))
  await other.context().close()
})

test('「フォロー中」には、自分とフォローした人の投稿だけが出る', async ({ page }) => {
  // 3人を登録して画面を何度も開くので長い（実測：Chrome 27秒・WebKit 33秒。上限は30秒）
  test.slow()
  await signUp(page)
  const followed = await signUpAnother(page)
  const stranger = await signUpAnother(page)
  const theirs = newText('フォローした人の投稿')
  const others = newText('フォローしていない人の投稿')
  await writePost(followed.page, theirs)
  await writePost(stranger.page, others)

  await page.goto('/')
  await page.getByRole('tab', { name: 'フォロー中' }).click()
  await expect(
    page.getByText(
      'まだ誰もフォローしていません。『すべて』や検索から、気になる人を探してみましょう',
    ),
  ).toBeVisible()

  await follow(page, followed.user.username)
  await page.goto('/')
  await expect(postCard(page, theirs)).toBeVisible()
  await expect(postCard(page, others)).toHaveCount(0)

  await page.reload()
  await expect(page.getByRole('tab', { name: 'フォロー中' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(postCard(page, theirs)).toBeVisible()

  await page.getByRole('tab', { name: 'すべて' }).click()
  await expect(postCard(page, others)).toBeVisible()
  await followed.page.context().close()
  await stranger.page.context().close()
})

test('投稿の詳細からフォローでき、スマホの引き出しに人数が出る', async ({ page }) => {
  const { page: other } = await signUpAnother(page)
  const text = newText()
  await writePost(other, text)
  const path = await openPost(other, text)
  await other.context().close()

  const me = await signUp(page)
  await page.goto(path)
  const button = postCard(page, text).getByRole('button', { name: /^フォローする/ })
  await waitForFollowReply(page, 'PUT', () => button.click())
  await expect(postCard(page, text).getByRole('button', { name: /^フォロー中/ })).toBeVisible()

  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/')
  await page.getByRole('button', { name: 'メニューを開く' }).click()
  await page.getByRole('link', { name: '1 フォロー', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/users/${me.username}/following$`))
})
