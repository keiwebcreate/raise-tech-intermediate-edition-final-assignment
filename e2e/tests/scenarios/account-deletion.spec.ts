import { expect, test, type Page } from '@playwright/test'

import {
  confirmWithdraw,
  deletionSection,
  openAccountDeletion,
  openWithdrawConfirm,
  passwordField,
  reloadButton,
  UNREACHED_MESSAGE,
  watchWithdrawRequests,
  withdrawAccount,
  withdrawButton,
  withdrawConfirmation,
} from '../../fixtures/account-deletion.ts'
import { apply, openParticipants, participantsDialog, writeEvent } from '../../fixtures/events.ts'
import { signUpAnother } from '../../fixtures/follows.ts'
import { createGroup, newWord, pressGroupAction } from '../../fixtures/groups.ts'
import { notificationCard, readNotifications, refreshBell } from '../../fixtures/notifications.ts'
import { openPost } from '../../fixtures/posts.ts'
import { isMobileWidth } from '../../fixtures/screen.ts'
import { expectHome, fillLogin, logout, newUser, PASSWORD, signUp } from '../../fixtures/user.ts'

// アカウントの退会（A-05・S-16。authentication.md 4.5）

const loginHeading = (page: Page) => page.getByRole('heading', { name: 'ログイン' })
const SWITCHED = '別のアカウントに切り替わっています。ページを読み込み直してください'

// スマホの投稿の詳細は、見出しが「←」で、引き出しを開くボタンがない。先に戻る
async function leaveDetail(page: Page) {
  if (!isMobileWidth(page)) return
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(page.getByRole('button', { name: 'メニューを開く', exact: true })).toBeVisible()
}

// 退会の画面や設定の中身が、どれも出ていないこと
async function expectNothingInside(page: Page) {
  await expect(loginHeading(page)).toBeVisible()
  await expect(deletionSection(page, 'deleted-data')).toHaveCount(0)
  await expect(page.getByText('退会すると、次のことが起きます。元には戻せません。')).toHaveCount(0)
  await expect(page.locator('[data-test="account-deletion-link"]')).toHaveCount(0)
  await expect(page.getByLabel('表示名', { exact: true })).toHaveCount(0)
}

test('退会すると「退会しました」が出て、「戻る」でも中は見えず、同じ名前で登録し直せる', async ({
  page,
}) => {
  const user = await signUp(page)
  await openAccountDeletion(page)

  await expect(page.getByRole('heading', { name: '退会', exact: true })).toBeVisible()
  await expect(deletionSection(page, 'deleted-data')).toContainText('投稿・コメント')
  for (const name of ['deleted-groups', 'canceled-events', 'canceled-applications'] as const) {
    await expect(deletionSection(page, name)).toContainText('ありません')
  }

  await withdrawAccount(page)

  // 「戻る」の先（設定の画面）は、ログイン画面に移される
  await page.goBack()
  await expect(page).toHaveURL(/\/login\?redirect=/)
  await expectNothingInside(page)

  // もう一度戻っても（ホーム）、中は出ない
  await page.goBack()
  await expectNothingInside(page)
  await expect(page.getByRole('heading', { name: 'ホーム', exact: true })).toHaveCount(0)

  // 同じメールアドレスとユーザー名で、すぐに登録し直せる
  await signUp(page, user)
})

test('グループとイベントを持つ人が退会すると、参加している人に中止と削除の通知が届く', async ({
  page,
}) => {
  test.slow()
  await signUp(page)
  const name = `${newWord()}の退会の会`
  const group = await createGroup(page, { name })
  await page.goto('/')
  const values = await writeEvent(page)
  const path = await openPost(page, values.title)

  const b = await signUpAnother(page)
  try {
    await b.page.goto(group.path)
    await pressGroupAction(b.page, '参加する')
    await b.page.goto(path)
    await apply(b.page)

    await leaveDetail(page)
    await openAccountDeletion(page)
    const groups = deletionSection(page, 'deleted-groups')
    await expect(groups.getByRole('heading')).toHaveText('消えるグループ（1件）')
    await expect(groups.getByRole('listitem')).toContainText(name)
    await expect(groups.getByRole('listitem')).toContainText('メンバー 2人')
    const events = deletionSection(page, 'canceled-events')
    await expect(events.getByRole('heading')).toHaveText('中止になるイベント（1件）')
    await expect(events.getByRole('listitem')).toContainText(values.title)
    await expect(events.getByRole('listitem')).toContainText('参加 1人')
    await expect(deletionSection(page, 'canceled-applications')).toContainText('ありません')

    await withdrawAccount(page)

    await refreshBell(b.page, 2)
    await readNotifications(b.page, 2)
    await expect(notificationCard(b.page, `『${values.title}』は中止になりました`)).toBeVisible()
    await expect(notificationCard(b.page, `『${name}』は削除されました`)).toBeVisible()
  } finally {
    await b.page.context().close()
  }
})

test('申し込みがある人が退会すると、イベントの参加者からいなくなる', async ({ page }) => {
  test.slow()
  const host = await signUpAnother(page)
  try {
    const values = await writeEvent(host.page)
    const path = await openPost(host.page, values.title)

    const user = await signUp(page)
    await page.goto(path)
    await apply(page)

    await host.page.reload()
    await openParticipants(host.page)
    const list = participantsDialog(host.page).locator('[data-test="participants-list"]')
    await expect(list).toContainText(`@${user.username}`)

    await leaveDetail(page)
    await openAccountDeletion(page)
    const applications = deletionSection(page, 'canceled-applications')
    await expect(applications.getByRole('heading')).toHaveText('取り消しになる申し込み（1件）')
    await expect(applications.getByRole('listitem')).toContainText(values.title)
    await expect(applications.getByRole('listitem')).toContainText('参加予定')
    await expect(deletionSection(page, 'deleted-groups')).toContainText('ありません')
    await expect(deletionSection(page, 'canceled-events')).toContainText('ありません')

    await withdrawAccount(page)

    await host.page.reload()
    await openParticipants(host.page)
    await expect(list).toContainText('まだ参加者はいません')
    await expect(list).not.toContainText(`@${user.username}`)
  } finally {
    await host.page.context().close()
  }
})

test('違うパスワードでは退会できず、読み直してもログインしたまま', async ({ page }, testInfo) => {
  // ログインの失敗と一緒に数えられる（15分に10回）ので、auth.spec.ts と同じく1つだけ
  test.skip(testInfo.project.name !== 'chromium', 'パスワードの間違いは Chrome だけで確かめる')
  await signUp(page)
  await openAccountDeletion(page)
  const seen = watchWithdrawRequests(page)

  await openWithdrawConfirm(page, 'wrong-password-1')
  await confirmWithdraw(page)

  await expect(page.getByText('パスワードが正しくありません', { exact: true })).toBeVisible()
  await expect(withdrawConfirmation(page)).toBeHidden()
  await expect(passwordField(page)).toHaveValue('')
  await expect(passwordField(page)).toBeFocused()
  expect(seen.statuses).toEqual([422])
  expect(seen.sent).toBe(1)

  await page.reload()
  await expect(withdrawButton(page)).toBeVisible()
  await expect(page).toHaveURL('/settings/account')
})

test('確認の「キャンセル」では送らず、画面の「キャンセル」で設定に戻る', async ({ page }) => {
  const user = await signUp(page)
  await openAccountDeletion(page)
  const seen = watchWithdrawRequests(page)

  await openWithdrawConfirm(page)
  await withdrawConfirmation(page).getByRole('button', { name: 'キャンセル', exact: true }).click()

  await expect(withdrawConfirmation(page)).toBeHidden()
  await expect(passwordField(page)).toHaveValue(PASSWORD)
  await expect(withdrawButton(page)).toBeFocused()

  await page.locator('[data-test="back-to-settings"]').click()

  await expect(page).toHaveURL('/settings/profile')
  await expect(page.getByLabel('表示名', { exact: true })).toHaveValue(user.displayName)
  expect(seen.sent).toBe(0)
})

test('別のタブで人が替わったあとに退会を押しても断られ、どちらも消えない', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  const next = await signUp(other, { ...newUser(), displayName: '次の利用者' })
  await logout(other)

  const first = await signUp(page, { ...newUser(), displayName: '前の利用者' })
  await openAccountDeletion(page)
  const seen = watchWithdrawRequests(page)

  await other.goto('/')
  await expectHome(other)
  await logout(other)
  await fillLogin(other, next)
  await expectHome(other)

  // E2E の利用者は同じパスワードなので、X-User-Id がなければ、次の利用者が消えてしまう
  await openWithdrawConfirm(page)
  await confirmWithdraw(page)

  await expect(page.getByText(SWITCHED)).toBeVisible()
  await expect(withdrawConfirmation(page)).toBeHidden()
  await expect(passwordField(page)).toHaveValue('')
  expect(seen.statuses.at(-1)).toBe(409)

  // 次の利用者はログインしたままで、前の利用者のプロフィールも残っている
  await other.reload()
  await expectHome(other)
  await other.goto(`/users/${first.username}`)
  await expect(other.getByText(`@${first.username}`, { exact: true })).toBeVisible()
  await expect(other.getByText(first.displayName, { exact: true }).first()).toBeVisible()
})

// 返事が届かなかったときの、画面の形（自動では送り直さない）
async function expectUnreached(page: Page) {
  await expect(page.locator('.v-alert').filter({ hasText: UNREACHED_MESSAGE })).toBeVisible()
  await expect(reloadButton(page)).toHaveText('ページを読み込み直す')
  await expect(reloadButton(page)).toBeFocused()
  await expect(withdrawConfirmation(page)).toBeHidden()
  await expect(passwordField(page)).toHaveValue('')
  await expect(withdrawButton(page)).toBeEnabled()
}

async function reloadFromAlert(page: Page) {
  await Promise.all([page.waitForEvent('load'), reloadButton(page).click()])
}

test('要求が届かなかったら読み込み直しを案内し、押すと退会の画面に戻る', async ({ page }) => {
  await signUp(page)
  await openAccountDeletion(page)
  const seen = watchWithdrawRequests(page)
  await page.route('**/api/auth/withdraw', (route) => route.abort('failed'))

  await openWithdrawConfirm(page)
  await confirmWithdraw(page)

  await expectUnreached(page)
  expect(seen.sent).toBe(1)

  await reloadFromAlert(page)

  await expect(withdrawButton(page)).toBeVisible()
  await expect(page).toHaveURL('/settings/account')
  await expect(reloadButton(page)).toHaveCount(0)
  expect(seen.sent).toBe(1)
})

test('返事だけが届かなかったら、読み込み直すとログイン画面になる', async ({ page }) => {
  await signUp(page)
  await openAccountDeletion(page)
  const seen = watchWithdrawRequests(page)
  const delivered: number[] = []
  await page.route('**/api/auth/withdraw', async (route) => {
    // 要求は本物のサーバーへ届け、返事だけをブラウザに渡さない
    const response = await route.fetch({ maxRetries: 0 })
    delivered.push(response.status())
    await route.abort('failed')
  })

  await openWithdrawConfirm(page)
  await confirmWithdraw(page)

  await expectUnreached(page)
  expect(delivered).toEqual([204])
  expect(seen.sent).toBe(1)

  await reloadFromAlert(page)

  await expect(loginHeading(page)).toBeVisible()
  await expect(deletionSection(page, 'deleted-data')).toHaveCount(0)
  expect(seen.sent).toBe(1)
})
