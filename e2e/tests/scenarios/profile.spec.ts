import { expect, test } from '@playwright/test'

import { signUpAnother } from '../../fixtures/follows.ts'
import { newText, postCard, writePost } from '../../fixtures/posts.ts'
import {
  chooseIcon,
  expectLoadedImage,
  openFromMenu,
  save,
  saveButton,
} from '../../fixtures/profile.ts'
import { signUp } from '../../fixtures/user.ts'

// プロフィールの「投稿」タブと編集（PF-01・PF-02。docs/features/profile.md 3章）

test('名前・自己紹介・アイコンを直すと、プロフィール・メニュー・投稿が新しくなる', async ({
  page,
}) => {
  const user = await signUp(page)
  const text = newText()
  await writePost(page, text)

  await openFromMenu(page, 'プロフィール')
  await expect(page.getByRole('tab', { name: '投稿' })).toHaveAttribute('aria-selected', 'true')
  await expect(postCard(page, text)).toBeVisible()

  await page.getByRole('link', { name: 'プロフィールを編集' }).click()
  await expect(page.getByRole('heading', { name: 'プロフィールの編集' })).toBeVisible()
  const name = '新しい名前'
  await page.getByRole('textbox', { name: '表示名' }).fill(name)
  await page.getByRole('textbox', { name: '自己紹介' }).fill('ミステリーが好き\n月に5冊')
  await chooseIcon(page)
  await save(page)

  await expect(page).toHaveURL(`/users/${user.username}`)
  await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible()
  await expect(page.getByText('ミステリーが好き')).toBeVisible()
  const card = postCard(page, text)
  await expect(card.getByRole('link', { name, exact: true })).toBeVisible()
  await expectLoadedImage(card.locator('.v-avatar img'))
  await expectLoadedImage(page.locator('.profile .v-avatar img'))

  await page.reload()
  await expectLoadedImage(postCard(page, text).locator('.v-avatar img'))
  const openDrawer = page.getByRole('button', { name: 'メニューを開く' })
  if (await openDrawer.isVisible()) {
    await expectLoadedImage(openDrawer.locator('img'))
  } else {
    const account = page.getByRole('button', { name: `${name}（アカウントのメニュー）` })
    await expectLoadedImage(account.locator('img'))
  }

  await openFromMenu(page, '設定')
  await page.getByRole('button', { name: '画像を外す' }).click()
  await save(page)

  await expect(page).toHaveURL(`/users/${user.username}`)
  await expect(postCard(page, text)).toBeVisible()
  // スマホの閉じた引き出しには、前に開いたときのアイコンが残る。開くと読み直すので、開いてから数える
  if (await openDrawer.isVisible()) {
    await openDrawer.click()
    await expect(page.locator('.v-navigation-drawer .counts')).toBeVisible()
  }
  await expect(page.getByRole('main').locator('.v-avatar img')).toHaveCount(0)
})

test('変えたまま離れるときは確かめる。ほかの人には編集のボタンが出ない', async ({ page }) => {
  const user = await signUp(page)
  const text = newText()
  await writePost(page, text)
  await openFromMenu(page, '設定')
  const input = page.getByRole('textbox', { name: '表示名' })
  await expect(input).toHaveValue(user.displayName)
  await input.fill('かきかけの名前')
  await expect(saveButton(page)).toBeEnabled()

  const question = page.getByText('編集内容を破棄しますか？')
  await page.goBack()
  await expect(question).toBeVisible()
  await page.getByRole('button', { name: 'キャンセル' }).click()
  await expect(question).toBeHidden()
  await expect(page).toHaveURL('/settings/profile')
  await expect(input).toHaveValue('かきかけの名前')

  await openFromMenu(page, 'ホーム')
  await page.getByRole('button', { name: '破棄する' }).click()
  await expect(page).toHaveURL('/')

  const { page: other } = await signUpAnother(page)
  await other.goto(`/users/${user.username}`)
  await expect(postCard(other, text)).toBeVisible()
  await expect(other.locator('article')).toHaveCount(1)
  await expect(other.getByRole('link', { name: 'プロフィールを編集' })).toHaveCount(0)
  await other.context().close()
})
