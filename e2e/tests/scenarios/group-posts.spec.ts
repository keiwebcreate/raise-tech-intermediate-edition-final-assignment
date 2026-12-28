import { expect, test, type Page, type Request, type Response } from '@playwright/test'

import { signUpAnother } from '../../fixtures/follows.ts'
import {
  choosePostPlace,
  createGroup,
  leave,
  newWord,
  pressGroupAction,
  requestRows,
  writeGroupPost,
} from '../../fixtures/groups.ts'
import { composeDialog, openCompose, postCard, writePost } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

function listReply(page: Page, path: string, tab?: string) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url())
    return (
      response.request().method() === 'GET' &&
      url.pathname === path &&
      (tab === undefined || url.searchParams.get('tab') === tab)
    )
  })
}

// 公開の対照投稿が本当に届いた返事で、会員限定の本文が漏れていないことを見る。
async function expectPublicList(response: Response, publicText: string, privateText: string) {
  expect(response.status()).toBe(200)
  const body = await response.text()
  expect(body).toContain(publicText)
  expect(body).not.toContain(privateText)
}

test('承認制への投稿はメンバーだけが読め、退会後の書きかけを自動で全員へ公開しない', async ({
  page,
}) => {
  test.slow()
  const a = await signUp(page)
  const token = newWord()
  const name = `${token}の承認制`
  const tag = `group${token}`
  const publicText = `公開の対照 ${token} #${tag}`
  const privateText = `会員限定の本文 ${token} #${tag}`
  const draftText = `退会後も公開しない書きかけ ${token}`
  const group = await createGroup(page, { name, policy: 'approval' })
  const b = await signUpAnother(page)
  const c = await signUpAnother(page)
  try {
    await b.page.goto(group.path)
    await pressGroupAction(b.page, '参加を申請する')
    await page.goto(`${group.path}/settings`)
    await expect(requestRows(page)).toHaveCount(1)
    await page.getByRole('button', { name: `承認する（@${b.user.username}）`, exact: true }).click()
    await expect(requestRows(page)).toHaveCount(0)

    await page.goto('/')
    await writePost(page, publicText)
    const saved = await writeGroupPost(page, name, privateText)
    expect(saved.group.id).toBe(group.id)
    await expect(page.locator('#timeline-tab-all')).toHaveAttribute('aria-selected', 'true')
    await expect(postCard(page, publicText)).toBeVisible()
    await expect(postCard(page, privateText)).toHaveCount(0)
    // M-01 の選択が、もう1つの入力欄に混ざらない。
    await expect(
      page.locator('.composer form').getByRole('combobox', { name: '出す場所', exact: true }),
    ).toHaveValue('自分のタイムライン')
    await page.locator('#timeline-tab-groups').click()
    await expect(postCard(page, privateText)).toBeVisible()
    await expect(postCard(page, privateText).locator('[data-test="post-group"]')).toHaveAttribute(
      'href',
      group.path,
    )
    await expect(postCard(page, privateText).locator('[data-test="post-group"]')).toHaveAttribute(
      'aria-label',
      `${name}（承認制）`,
    )

    await b.page.goto('/')
    await b.page.locator('#timeline-tab-groups').click()
    await expect(postCard(b.page, privateText)).toBeVisible()
    await expect(postCard(b.page, privateText).locator('[data-test="post-group"]')).toContainText(
      name,
    )

    // C の「すべて」、A のプロフィール、同じタグの一覧には、対照だけがある。
    for (const target of [
      { path: '/', api: '/api/timeline', tab: 'all' },
      { path: `/users/${a.username}`, api: `/api/users/${a.username}/posts` },
      { path: `/hashtags/${tag}`, api: `/api/hashtags/${tag}/posts` },
    ]) {
      const reply = listReply(c.page, target.api, target.tab)
      await c.page.goto(target.path)
      await expectPublicList(await reply, publicText, privateText)
      await expect(postCard(c.page, publicText)).toBeVisible()
      await expect(postCard(c.page, privateText)).toHaveCount(0)
      await expect(
        c.page.locator('[data-test="post-group"]').filter({ hasText: name }),
      ).toHaveCount(0)
    }
    const detailReply = listReply(c.page, `/api/posts/${saved.id}`)
    await c.page.goto(`/posts/${saved.id}`)
    const detail = await detailReply
    expect(detail.status()).toBe(404)
    expect(await detail.text()).not.toContain(privateText)
    await expect(c.page.getByText('この投稿は見つかりません', { exact: true })).toBeVisible()

    // B は入力欄を残したまま、同じ Cookie を使う別の画面で退会する。
    await openCompose(b.page)
    const dialog = composeDialog(b.page)
    await choosePostPlace(b.page, dialog, name)
    const placeHint = dialog.getByText('このグループのメンバーだけが見られます', { exact: true })
    await expect(placeHint).toBeVisible()
    const textbox = dialog.getByRole('textbox', { name: '本文', exact: true })
    await textbox.fill(draftText)
    const membershipPage = await b.page.context().newPage()
    try {
      await membershipPage.goto(group.path)
      await leave(membershipPage, name)
    } finally {
      await membershipPage.close()
    }
    const sent: { content: string; groupId?: number }[] = []
    const track = (request: Request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/posts') {
        sent.push(request.postDataJSON() as { content: string; groupId?: number })
      }
    }
    b.page.on('request', track)
    const rejectedReply = b.page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/posts',
    )
    await dialog.getByRole('button', { name: '投稿する', exact: true }).click()
    const rejected = await rejectedReply
    expect(rejected.status()).toBe(409)
    expect(await rejected.json()).toMatchObject({ code: 'NOT_GROUP_MEMBER' })
    await expect(textbox).toHaveValue(draftText)
    // 欄の下の説明の入れ物も role="alert" なので、赤い枠だけに絞る。
    const rejection = dialog.locator('.v-alert')
    await expect(rejection).toHaveCount(1)
    await expect(rejection).toHaveText('このグループには投稿できません')
    await expect(dialog.locator('[data-test="place-dropped"]')).toHaveText(
      '「自分のタイムライン」に戻しました。ログインしている人全員が見られます',
    )
    await expect(dialog.getByRole('combobox', { name: '出す場所', exact: true })).toHaveValue(
      '自分のタイムライン',
    )
    // グループ向けの説明が残ると、公開の範囲を見誤る。
    await expect(placeHint).toBeHidden()
    await expect(dialog.getByRole('button', { name: '投稿する', exact: true })).toBeEnabled()
    expect(sent).toEqual([expect.objectContaining({ content: draftText, groupId: group.id })])

    // 戻ったあとの「投稿する」は確認を出すだけ。「戻る」なら送らず、書きかけが残る。
    const submit = dialog.getByRole('button', { name: '投稿する', exact: true })
    await submit.click()
    // 確認は投稿のモーダルの外に出るので、画面全体から探す。
    const confirmation = b.page.getByRole('dialog', { name: '確認', exact: true })
    await expect(confirmation).toContainText(
      `「${name}」のメンバーではなくなったため、グループには投稿できません。自分のタイムラインに投稿すると、ログインしている人全員に公開されます。投稿しますか？`,
    )
    await expect(confirmation.getByRole('button', { name: '投稿する', exact: true })).toBeVisible()
    await confirmation.getByRole('button', { name: '戻る', exact: true }).click()
    await expect(confirmation).toBeHidden()
    await expect(textbox).toHaveValue(draftText)
    await expect(dialog.locator('[data-test="place-dropped"]')).toHaveText(
      '「自分のタイムライン」に戻しました。ログインしている人全員が見られます',
    )
    await expect(submit).toBeFocused()
    expect(sent).toHaveLength(1)

    // 公開一覧と、A が読めるグループ一覧を、対照投稿つきで確認する。
    const outsideReply = listReply(page, '/api/timeline', 'all')
    await page.locator('#timeline-tab-all').click()
    await expectPublicList(await outsideReply, publicText, draftText)
    await expect(postCard(page, publicText)).toBeVisible()
    await expect(postCard(page, draftText)).toHaveCount(0)
    const insideReply = listReply(page, '/api/timeline', 'groups')
    await page.locator('#timeline-tab-groups').click()
    await expectPublicList(await insideReply, privateText, draftText)
    await expect(postCard(page, privateText)).toBeVisible()
    await expect(postCard(page, draftText)).toHaveCount(0)
    const ownPosts = await b.page.request.get(
      new URL(`/api/users/${b.user.username}/posts`, b.page.url()).href,
    )
    expect(ownPosts.status()).toBe(200)
    expect(await ownPosts.text()).not.toContain(draftText)
    expect(sent).toHaveLength(1)
    await expect(textbox).toHaveValue(draftText)
    b.page.off('request', track)
  } finally {
    await b.page.context().close()
    await c.page.context().close()
  }
})
