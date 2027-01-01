import { expect, test, type Page } from '@playwright/test'

import { follow, followButton, signUpAnother, waitForFollowReply } from '../../fixtures/follows.ts'
import { createGroup, groupAction, newWord, writeGroupPost } from '../../fixtures/groups.ts'
import { deletePost, newText, writePost } from '../../fixtures/posts.ts'
import {
  expectRepost,
  originalPost,
  pressRepost,
  repostButton,
  repostCount,
  repostedUsers,
  repostRow,
} from '../../fixtures/reposts.ts'
import { newUser, signUp } from '../../fixtures/user.ts'

async function all(page: Page) {
  await page.goto('/')
  const reply = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/timeline' && response.request().method() === 'GET',
  )
  await page.getByRole('tab', { name: 'すべて', exact: true }).click()
  expect((await reply).status()).toBe(200)
  await expect(page.locator('#timeline-tabpanel .v-skeleton-loader')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'すべて', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
}

const TO_APPROVAL =
  '参加方法を「承認制」に変えますか？ これまでの投稿もメンバーだけが見られるようになります。リポストは消え、メンバーでない人のイベントの申し込みは取り消しになり、本人に通知します'
const TO_OPEN =
  '参加方法を「誰でも入れる」に変えますか？ これまでの投稿も、ログインしている全員が見られるようになります。承認待ちの人は、全員メンバーになります'

async function changePolicy(page: Page, path: string, policy: 'open' | 'approval') {
  await page.goto(`${path}/settings?tab=edit`)
  await page.locator(`input[name="joinPolicy"][value="${policy}"]`).check()
  await page.locator('[data-test="save-group"]').click()
  const dialog = page.getByRole('dialog', { name: '確認', exact: true })
  await expect(dialog.locator('.v-card-text')).toHaveText(
    policy === 'approval' ? TO_APPROVAL : TO_OPEN,
  )
  const reply = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${path}` && response.request().method() === 'PATCH',
  )
  await dialog.getByRole('button', { name: '変更する', exact: true }).click()
  expect((await reply).status()).toBe(200)
  await expect(page.getByText('保存しました', { exact: true })).toBeVisible()
}

test('広める・一覧からフォローする・取り消す（読み直すまでは行を動かさない）', async ({ page }) => {
  test.slow()
  await signUp(page)
  const text = newText('広める元の投稿')
  const newer = newText('自分の新しい投稿')
  await writePost(page, text)
  await writePost(page, newer)
  const b = await signUpAnother(page, { ...newUser(), displayName: `広める人${newWord()}` })
  try {
    const c = await signUpAnother(page)
    try {
      await follow(c.page, b.user.username)
      await all(b.page)
      await expect(originalPost(b.page, text)).toHaveCount(1)
      await pressRepost(b.page, originalPost(b.page, text))
      await expectRepost(originalPost(b.page, text), true, 1)
      await expect(repostRow(b.page, text)).toHaveCount(0)
      // 他テストの投稿を含めず、自分の投稿どうしの順番だけを見る。
      const own = () =>
        b.page.locator('article').filter({ hasText: new RegExp(`${text}|${newer}`) })
      await expect(own().locator('[data-test="content"]')).toHaveText([newer, text])
      await b.page.reload()
      await expect(repostRow(b.page, text).locator('[data-test="reposted-by"]')).toHaveText(
        'リポストしました',
      )
      await expect(own().locator('[data-test="content"]')).toHaveText([text, newer, text])
      await expectRepost(repostRow(b.page, text), true, 1)
      await expectRepost(originalPost(b.page, text), true, 1)

      await c.page.goto('/')
      await c.page.getByRole('tab', { name: 'フォロー中', exact: true }).click()
      const label = repostRow(c.page, text).locator('[data-test="reposted-by"]')
      await expect(label).toHaveText(`${b.user.displayName}さんがリポスト`)
      await expect(originalPost(c.page, text)).toHaveCount(0)
      await label.click()
      await expect(c.page).toHaveURL(`/users/${b.user.username}`)
      await expect(c.page.getByRole('tab', { name: '投稿', exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      )
      await expect(repostRow(c.page, text)).toBeVisible()

      await page.reload()
      await repostCount(originalPost(page, text)).click()
      const dialog = repostedUsers(page)
      await expect(
        dialog.getByRole('link', { name: b.user.displayName, exact: true }),
      ).toBeVisible()
      await waitForFollowReply(page, 'PUT', () =>
        followButton(page, 'フォローする', b.user.username).click(),
      )
      await expect(followButton(page, 'フォロー中', b.user.username)).toBeVisible()
      await dialog.locator('[data-test="close-users"]').click()

      await pressRepost(b.page, repostRow(b.page, text), 'DELETE')
      await expectRepost(repostRow(b.page, text), false, 0)
      await expectRepost(originalPost(b.page, text), false, 0)
      await expect(own().locator('[data-test="content"]')).toHaveText([text, newer, text])
      await b.page.reload()
      await expect(repostRow(b.page, text)).toHaveCount(0)
      await expectRepost(originalPost(b.page, text), false, 0)
      await expect(own().locator('[data-test="content"]')).toHaveText([newer, text])
    } finally {
      await c.page.context().close()
    }
  } finally {
    await b.page.context().close()
  }
})

test('連打は最後の状態になり、通信失敗では戻して2回目を送らない', async ({ page }) => {
  await signUp(page)
  const text = newText('連打と失敗')
  await writePost(page, text)
  const row = originalPost(page, text)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const methods: string[] = []
  await page.route('**/repost', async (route) => {
    methods.push(route.request().method())
    await gate
    await route.continue()
  })
  try {
    await repostButton(row).click()
    await expect.poll(() => methods).toEqual(['PUT'])
    await repostButton(row).click()
    await expectRepost(row, false, 0)
    await repostButton(row).click()
    await expectRepost(row, true, 1)
    const reply = page.waitForResponse((response) => response.url().endsWith('/repost'))
    release()
    expect((await reply).status()).toBe(200)
    await page.unroute('**/repost')
    await page.reload()
    await expectRepost(originalPost(page, text), true, 1)
    expect(methods).toEqual(['PUT'])
    await pressRepost(page, originalPost(page, text), 'DELETE')
    await page.reload()
    await expectRepost(originalPost(page, text), false, 0)

    let fail!: () => void
    const failure = new Promise<void>((resolve) => {
      fail = resolve
    })
    const failedMethods: string[] = []
    await page.route('**/repost', async (route) => {
      failedMethods.push(route.request().method())
      await failure
      await route.abort('failed')
    })
    await repostButton(originalPost(page, text)).click()
    await expect.poll(() => failedMethods).toEqual(['PUT'])
    // 待っている間の変更が残っていても、失敗後に次の送信をしない。
    await repostButton(originalPost(page, text)).click()
    await repostButton(originalPost(page, text)).click()
    await expectRepost(originalPost(page, text), true, 1)
    fail()
    await expect(page.getByText('リポストに失敗しました', { exact: true })).toBeVisible()
    await expectRepost(originalPost(page, text), false, 0)
    await expect(page).toHaveURL('/')
    // お知らせが自然に閉じるまで観測し、自動再送がないことも確かめる。
    await expect(page.getByText('リポストに失敗しました', { exact: true })).toBeHidden()
    expect(failedMethods).toEqual(['PUT'])
    await page.reload()
    await expectRepost(originalPost(page, text), false, 0)
    await expect(repostRow(page, text)).toHaveCount(0)
  } finally {
    release()
    await page.unroute('**/repost')
  }
})

test('元の投稿を消すと、フォロー中のリポストも読み直したら消える', async ({ page }) => {
  test.slow()
  await signUp(page)
  const text = newText('消す元の投稿')
  await writePost(page, text)
  const b = await signUpAnother(page)
  try {
    await all(b.page)
    await pressRepost(b.page, originalPost(b.page, text))
    const c = await signUpAnother(page)
    try {
      await follow(c.page, b.user.username)
      await c.page.goto('/')
      await c.page.getByRole('tab', { name: 'フォロー中', exact: true }).click()
      await expect(repostRow(c.page, text)).toBeVisible()
      await deletePost(page, text)
      await c.page.reload()
      await expect(c.page.getByText('まだ投稿がありません', { exact: true })).toBeVisible()
      await expect(c.page.locator('article').filter({ hasText: text })).toHaveCount(0)
    } finally {
      await c.page.context().close()
    }
  } finally {
    await b.page.context().close()
  }
})

test('公開グループのリポストは承認制で消え、薄いボタンは送らず、公開に戻しても復活しない', async ({
  page,
  browserName,
}) => {
  test.slow()
  await signUp(page)
  const name = `${newWord()}のリポストの会`
  const group = await createGroup(page, { name })
  const text = newText('グループで広める投稿')
  const saved = await writeGroupPost(page, name, text)
  const b = await signUpAnother(page)
  try {
    await b.page.goto(group.path)
    await expect(groupAction(b.page)).toHaveText('参加する')
    await pressRepost(b.page, originalPost(b.page, text))
    await all(b.page)
    await expect(repostRow(b.page, text)).toBeVisible()
    await expect(repostRow(b.page, text).locator('[data-test="post-group"]')).toHaveText(name)
    await expect(originalPost(b.page, text)).toHaveCount(0)
    await changePolicy(page, group.path, 'approval')
    const reply = b.page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/timeline' &&
        response.request().method() === 'GET',
    )
    await b.page.reload()
    const response = await reply
    expect(response.status()).toBe(200)
    const body: { items: { post: { id: number } }[] } = await response.json()
    expect(body.items.some((item) => item.post.id === saved.id)).toBe(false)
    await expect(b.page.locator('article').filter({ hasText: text })).toHaveCount(0)
    await b.page.goto(group.path)
    await expect(b.page.locator('[data-test="members-locked"]')).toBeVisible()
    await expect(b.page.locator('article').filter({ hasText: text })).toHaveCount(0)

    await page.goto(group.path)
    const button = repostButton(originalPost(page, text))
    await expect(button).toHaveAttribute('aria-disabled', 'true')
    // マウスで押す前はフォーカスがないので、通常の薄さが分かる。
    await page.getByRole('heading').first().click()
    await expect(button).toHaveCSS('opacity', '0.4')
    const writes: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('/repost')) writes.push(request.method())
    })
    await button.click({ force: true })
    const reason = page.getByText('メンバー限定の投稿はリポストできません', { exact: true })
    await expect(reason).toBeVisible()
    // 実際のキー操作でも click が作られ、カードの詳細へ抜けない。
    await button.focus()
    // Firefox は、マウスで押してフォーカスがある所には、キーを押しても枠を出さない。キーボードで入り直す
    // （WebKit は Tab でボタンに移らないので、この2回は Firefox だけ）
    if (browserName === 'firefox') {
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
    }
    await button.press('Enter')
    await expect(button).toBeFocused()
    await expect(button).toHaveCSS('opacity', '1')
    await expect(button.locator('.v-icon')).toHaveCSS('opacity', '0.4')
    await button.press('Space')
    await button.press('Enter')
    await expect(reason).toBeVisible()
    await expect(page).toHaveURL(group.path)
    await expectRepost(originalPost(page, text), false, 0)
    expect(writes).toEqual([])

    await changePolicy(page, group.path, 'open')
    await all(b.page)
    await expect(repostRow(b.page, text)).toHaveCount(0)
    await b.page.goto(group.path)
    await expectRepost(originalPost(b.page, text), false, 0)
    await expect(repostButton(originalPost(b.page, text))).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
  } finally {
    await b.page.context().close()
  }
})
