import { expect, test, type BrowserContext } from '@playwright/test'

import { createGroup, groupCard, newWord } from '../../fixtures/groups.ts'
import { openFromMenu, saveButton } from '../../fixtures/profile.ts'
import { isMobileWidth } from '../../fixtures/screen.ts'
import { expectHome, fillLogin, fillSignup, logout, newUser, signUp } from '../../fixtures/user.ts'

// 認証（A-01〜A-04。docs/features/authentication.md）
const loginHeading = { name: 'ログイン' }

async function cookieNames(context: BrowserContext) {
  return (await context.cookies()).map((cookie) => cookie.name)
}

// アクセストークンだけを消す（15分が過ぎたのと同じ状態）
async function expireAccessToken(context: BrowserContext) {
  expect(await cookieNames(context)).toContain('access_token')
  await context.clearCookies({ name: 'access_token' })
}

test('新規登録すると、そのままホームが出る', async ({ page }) => {
  await signUp(page)

  await expect(page).toHaveURL('/')
  // 空の文言は、ほかのテストの投稿が DB にあると出ないので、見出しで確かめる
  await expectHome(page)
})

test('登録済みのメールアドレス・ユーザー名は、欄の下に文言が出る', async ({ page }) => {
  const user = await signUp(page)
  await logout(page)

  await page.goto('/signup')
  await fillSignup(page, user)

  await expect(page.getByText('このメールアドレスは登録済みです')).toBeVisible()
  await expect(page.getByText('このユーザー名は使われています')).toBeVisible()
  await expect(page).toHaveURL('/signup')
})

test('ログアウトするとログイン画面へ。「戻る」でも中は見えない', async ({ page }) => {
  await signUp(page)
  await logout(page)

  await page.goBack()

  await expect(page.getByRole('heading', loginHeading)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ホーム', exact: true })).toHaveCount(0)
})

test('ログアウトを押してからログイン画面が出るまで、認証のほかは読みに行かない', async ({
  page,
}) => {
  await signUp(page)
  // ホームの最初の読み込みが終わってから、数え始める
  await page.goto('/', { waitUntil: 'networkidle' })
  await expectHome(page)

  // 先にメニューを開く。スマホの引き出しは、開くとフォロー数を読むので、読み終わってから数え始める
  await page.getByRole('button', { name: /メニューを開く|アカウントのメニュー/ }).click()
  const logoutButton = page.getByRole('button', { name: 'ログアウト' })
  await expect(logoutButton).toBeVisible()
  if (isMobileWidth(page)) await expect(page.locator('.v-navigation-drawer .counts')).toBeVisible()

  const requested: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/')) requested.push(`${request.method()} ${pathname}`)
  })

  await logoutButton.click()
  await expect(page.getByRole('heading', loginHeading)).toBeVisible()

  // 数えられていること（ログアウトの要求が見えている）
  expect(requested).toContain('POST /api/auth/logout')
  expect(requested.filter((line) => !line.includes(' /api/auth/'))).toEqual([])
})

test('ログインすると、開こうとしていた画面へ戻る', async ({ page }) => {
  const user = await signUp(page)
  await logout(page)

  await page.goto('/?x=1')
  await expect(page.getByRole('heading', loginHeading)).toBeVisible()
  await fillLogin(page, user)

  await expectHome(page)
  await expect(page).toHaveURL('/?x=1')
})

test('違うパスワードは、文言が出てパスワードの欄が空になる', async ({ page }, testInfo) => {
  // 6ブラウザで流すと、15分に10回の失敗の制限に届きうるので、1つだけ
  test.skip(testInfo.project.name !== 'chromium', 'ログインの失敗は Chrome だけで確かめる')
  await page.goto('/login')

  await fillLogin(page, newUser(), 'wrong-password-1')

  await expect(page.getByText('メールアドレスまたはパスワードが正しくありません')).toBeVisible()
  await expect(page.getByLabel('パスワード', { exact: true })).toHaveValue('')
})

test('別のタブで人が替わると、前の人のプロフィール入力は残り、保存は断られる', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  const nextUser = await signUp(other, { ...newUser(), displayName: '次の利用者' })
  await logout(other)

  await signUp(page)
  await openFromMenu(page, '設定')
  const name = page.getByLabel('表示名', { exact: true })
  await name.fill('保存前の名前')

  await other.goto('/')
  await expectHome(other)
  await logout(other)
  await fillLogin(other, nextUser)
  await expectHome(other)

  await saveButton(page).click()

  await expect(
    page.getByText('別のアカウントに切り替わっています。ページを読み込み直してください'),
  ).toBeVisible()
  await expect(name).toHaveValue('保存前の名前')

  await openFromMenu(other, '設定')
  await expect(other.getByLabel('表示名', { exact: true })).toHaveValue(nextUser.displayName)
})

test('別のタブで人が替わると、前のタブで画面を移っても、新しい人の中身は出ない', async ({
  page,
  context,
}) => {
  await signUp(page)
  // もう1つのタブで、別の人に入れ替わって、その人だけの中身（参加中のグループ）を作る
  const other = await context.newPage()
  await other.goto('/')
  await expectHome(other)
  await logout(other)
  const nextUser = await signUp(other, { ...newUser(), displayName: '次の利用者' })
  const groupName = newWord()
  await createGroup(other, { name: groupName })

  // 開き直さず、メニューから移る
  await page.getByRole('link', { name: 'グループ', exact: true }).click()

  const alert = page.locator('[data-test="user-changed"]')
  await expect(alert).toHaveRole('alert')
  await expect(alert).toContainText(
    '別のアカウントに切り替わっています。ページを読み込み直してください',
  )
  await expect(page).toHaveURL('/groups?tab=joined')
  await expect(groupCard(page, groupName)).toHaveCount(0)
  await expect(page.getByText(nextUser.displayName)).toHaveCount(0)

  // 読み込み直すと、新しい人の画面になる（上で出なかった中身が、ここでは出る）
  await alert.getByRole('button', { name: 'もう一度読み込む' }).click()

  await expect(groupCard(page, groupName)).toBeVisible()
  await expect(alert).toHaveCount(0)
})

test('アクセストークンが切れても、開き直すとログインが続く', async ({ page, context }) => {
  await signUp(page)
  await expireAccessToken(context)

  await page.reload()

  await expectHome(page)
  expect(await cookieNames(context)).toContain('access_token')
})

test('Cookie が2つともなくなると、ログイン画面へ', async ({ page, context }) => {
  await signUp(page)
  await context.clearCookies({ name: 'access_token' })
  await context.clearCookies({ name: 'refresh_token' })

  await page.reload()

  await expect(page.getByRole('heading', loginHeading)).toBeVisible()
  // 開き直した人には、期限切れの文言を出さない
  await expect(page.getByText('ログインの有効期限が切れました')).toHaveCount(0)
})

test('2つのタブで同時に開き直しても、ログアウトされない', async ({ page, context }) => {
  await signUp(page)
  const other = await context.newPage()
  await other.goto('/')
  await expectHome(other)
  await expireAccessToken(context)

  await Promise.all([page.reload(), other.reload()])

  await expectHome(page)
  await expectHome(other)
  // 使い回しとみなされて取り消されていないことを、もう一度の更新で確かめる
  await expireAccessToken(context)
  await page.reload()
  await expectHome(page)
})
