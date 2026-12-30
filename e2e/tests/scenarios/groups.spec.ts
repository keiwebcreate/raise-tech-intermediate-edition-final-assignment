import { expect, test } from '@playwright/test'

import { signUpAnother } from '../../fixtures/follows.ts'
import {
  countMemberRequests,
  createGroup,
  groupAction,
  groupCard,
  leave,
  longGroupName,
  memberRows,
  newWord,
  pressGroupAction,
  requestRows,
  searchGroups,
  withdraw,
} from '../../fixtures/groups.ts'
import { newUser, signUp } from '../../fixtures/user.ts'
import { composeDialog } from '../../fixtures/posts.ts'

// 「管理者の名前が残らない」を確かめられるように、2人は違う表示名にする
const namedUser = (role: string) => ({ ...newUser(), displayName: `${role}${newWord()}` })

test('誰でも入れるグループを作り、探して参加し、退会する（320px の「＋」はメンバーだけ）', async ({
  page,
}) => {
  test.slow()
  await signUp(page, namedUser('管理'))
  const name = longGroupName()
  const { path } = await createGroup(page, { name, description: '本を読む会' })
  await expect(page.locator('[data-test="group-count"]')).toHaveText('メンバー 1人')

  const b = await signUpAnother(page, namedUser('参加'))
  try {
    await searchGroups(b.page, name)
    await expect(groupCard(b.page, name)).toHaveCount(1)
    await groupCard(b.page, name).locator('[data-test="group-link"]').click()
    await expect(b.page).toHaveURL(path)

    await pressGroupAction(b.page, '参加する')
    await expect(b.page.getByText('参加しました', { exact: true })).toBeVisible()
    await expect(b.page.locator('[data-test="group-count"]')).toHaveText('メンバー 2人')
    await b.page.locator('#group-tab-members').click()
    await expect(memberRows(b.page)).toHaveCount(2)
    await expect(memberRows(b.page).filter({ hasText: b.user.displayName })).toHaveCount(1)

    await b.page.goto('/groups')
    await expect(groupCard(b.page, name)).toHaveCount(1)
    await expect(groupCard(b.page, name).locator('[data-test="group-status"]')).toHaveText(
      'メンバー',
    )

    await groupCard(b.page, name).locator('[data-test="group-link"]').click()
    await b.page.locator('#group-tab-members').click()
    await leave(b.page, name)
    await expect(groupAction(b.page)).toHaveText('参加する')
    await expect(b.page.locator('[data-test="group-count"]')).toHaveText('メンバー 1人')
    await expect(memberRows(b.page)).toHaveCount(1)

    await b.page.goto('/groups')
    await expect(b.page.getByText('まだ参加しているグループはありません')).toBeVisible()
    await expect(groupCard(b.page, name)).toHaveCount(0)
    await b.page.setViewportSize({ width: 320, height: 640 })
    await b.page.goto(path)
    await expect(groupAction(b.page)).toHaveText('参加する')
    await expect(b.page.getByText('まだ投稿がありません', { exact: true })).toBeVisible()
    await expect(b.page.locator('[data-test="compose-fab"]')).toHaveCount(0)
  } finally {
    await b.page.context().close()
  }

  // スマホの幅で開き直す。長い名前は上の帯で「…」にして、横にはみ出さない
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto(`${path}?tab=members`)
  await expect(page.locator('[data-test="bottom-menu"]')).toBeVisible()
  await expect(page.locator('[data-test="group-name"]')).toHaveText(name)
  await expect(memberRows(page)).toHaveCount(1)
  await expect(page.locator('[data-test="compose-fab"]')).toBeVisible()
  const heading = page.locator('header h1')
  await expect(heading).toHaveText(name)
  expect(
    await heading.evaluate((element) => element.scrollWidth > element.clientWidth),
    '名前が上の帯に入りきらない長さであること',
  ).toBe(true)

  await page.locator('[data-test="compose-fab"]').click()
  await expect(composeDialog(page)).toBeVisible()
  await expect(composeDialog(page).locator('.v-select__selection')).toContainText(name)
  await composeDialog(page).getByRole('button', { name: '閉じる', exact: true }).click()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
    'ページが横にはみ出さないこと',
  ).toBe(true)

  // 「＋」の確かめ方が正しいこと：グループの一覧では出る
  await page.goto('/groups')
  await expect(page.locator('[data-test="compose-fab"]')).toBeVisible()
})

test('承認制のグループで、申請・取り下げ・お断り・承認・退会をする（承認前はメンバーを読まない）', async ({
  page,
}) => {
  test.slow()
  const a = await signUp(page, namedUser('管理'))
  const name = `${newWord()}の承認制`
  const { path, id } = await createGroup(page, { name, policy: 'approval' })
  const settings = `${path}/settings`

  const b = await signUpAnother(page, namedUser('申請'))
  try {
    // 数え始めるのは、B がグループのページを開く前
    const memberRequests = countMemberRequests(b.page, id)
    const locked = b.page.locator('[data-test="members-locked"]')

    await searchGroups(b.page, name)
    await groupCard(b.page, name).locator('[data-test="group-link"]').click()
    await expect(locked).toHaveText('このグループの投稿はメンバーだけが見られます')
    await expect(b.page.locator('#group-tabpanel')).toHaveCount(0)
    await expect(memberRows(b.page)).toHaveCount(0)

    await pressGroupAction(b.page, '参加を申請する')
    await expect(b.page.getByText('参加を申請しました', { exact: true })).toBeVisible()
    await expect(groupAction(b.page)).toHaveText('申請を取り下げる')
    await expect(locked).toBeVisible()

    await withdraw(b.page)
    await expect(b.page.getByText('申請を取り下げました', { exact: true })).toBeVisible()
    await expect(groupAction(b.page)).toHaveText('参加を申請する')

    await pressGroupAction(b.page, '参加を申請する')
    await expect(groupAction(b.page)).toHaveText('申請を取り下げる')

    // A が「設定」からお断りする
    await page.reload()
    await groupAction(page).click()
    await expect(page).toHaveURL(`${settings}?tab=requests`)
    await expect(requestRows(page)).toHaveCount(1)
    await page.getByRole('button', { name: `お断りする（@${b.user.username}）` }).click()
    await expect(
      page.getByText(`${b.user.displayName}さんの申請をお断りしました`, { exact: true }),
    ).toBeVisible()
    await expect(page.getByText('承認待ちの人はいません')).toBeVisible()

    await b.page.reload()
    await expect(locked).toBeVisible()
    await pressGroupAction(b.page, '参加を申請する')
    await expect(groupAction(b.page)).toHaveText('申請を取り下げる')
    await b.page.reload()
    await expect(groupAction(b.page)).toHaveText('申請を取り下げる')
    await expect(locked).toBeVisible()
    await expect(memberRows(b.page)).toHaveCount(0)
    await expect(b.page.locator('#group-tab-members')).toHaveCount(0)
    expect(memberRequests.value, '承認されるまで、メンバーの一覧の API を呼ばない').toBe(0)

    // A が承認する
    await page.reload()
    await expect(requestRows(page)).toHaveCount(1)
    await page.getByRole('button', { name: `承認する（@${b.user.username}）` }).click()
    await expect(
      page.getByText(`${b.user.displayName}さんの参加を承認しました`, { exact: true }),
    ).toBeVisible()
    await expect(requestRows(page)).toHaveCount(0)

    await b.page.goto(`${path}?tab=members`)
    await expect(memberRows(b.page)).toHaveCount(2)
    // A の名前は、「管理者」の所とメンバーの一覧の2つ
    await expect(b.page.getByText(a.displayName)).toHaveCount(2)
    // 数え方（URL）が正しいことも確かめる
    expect(memberRequests.value).toBeGreaterThan(0)

    // 退会すると、読み直さなくても、A の名前は「管理者」の所だけになる
    const beforeLeave = memberRequests.value
    await leave(b.page, name)
    await expect(groupAction(b.page)).toHaveText('参加を申請する')
    await expect(locked).toBeVisible()
    await expect(b.page.locator('#group-tabpanel')).toHaveCount(0)
    await expect(memberRows(b.page)).toHaveCount(0)
    await expect(b.page.getByText(a.displayName)).toHaveCount(1)
    await expect(b.page.locator('[data-test="group-owner"]')).toContainText(a.displayName)

    await b.page.reload()
    await expect(locked).toBeVisible()
    await expect(b.page.getByText(a.displayName)).toHaveCount(1)
    expect(memberRequests.value, '退会したあとも呼ばない').toBe(beforeLeave)
  } finally {
    await b.page.context().close()
  }
})
