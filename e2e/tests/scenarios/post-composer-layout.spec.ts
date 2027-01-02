import { expect, test, type Locator } from '@playwright/test'

import { eventDialog, openEvent } from '../../fixtures/events.ts'
import { createGroup, newWord } from '../../fixtures/groups.ts'
import { composeDialog, newText, openCompose, openMenu, writePost } from '../../fixtures/posts.ts'
import { signUp } from '../../fixtures/user.ts'

async function expectAvatarBesideField(container: Locator, name: '本文' | '説明') {
  const avatar = container.locator('[data-test="composer-avatar"]')
  const field = container.getByRole('textbox', { name, exact: true })
  await expect(avatar).toBeVisible()
  await expect(field).toBeVisible()

  // 同じフレームの座標を取り、アイコンが入力欄の左で高さ方向に重なることを確かめる。
  const fieldElement = await field.elementHandle()
  const boxes = await avatar.evaluate((icon, input) => {
    const a = icon.getBoundingClientRect()
    const b = input.getBoundingClientRect()
    return {
      avatar: { right: a.right, top: a.top, bottom: a.bottom },
      field: { left: b.left, top: b.top, bottom: b.bottom },
    }
  }, fieldElement)
  expect(boxes.avatar.right).toBeLessThanOrEqual(boxes.field.left)
  expect(boxes.avatar.top).toBeLessThan(boxes.field.bottom)
  expect(boxes.field.top).toBeLessThan(boxes.avatar.bottom)
}

test.describe('PC の投稿欄', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('タイムラインの固定欄と新規・編集・イベントのモーダルでアイコンと入力欄が横に並ぶ', async ({
    page,
  }) => {
    await signUp(page)
    await test.step('タイムラインの固定欄', async () => {
      await expectAvatarBesideField(page.getByRole('tabpanel'), '本文')
    })
    const dialog = composeDialog(page)
    await test.step('新規のモーダル', async () => {
      await openCompose(page)
      await expectAvatarBesideField(dialog, '本文')
      await dialog.getByRole('button', { name: '閉じる', exact: true }).click()
      await expect(dialog).toBeHidden()
    })
    await test.step('編集のモーダル', async () => {
      const text = newText()
      await writePost(page, text)
      await openMenu(page, text, '編集')
      await expect(dialog.getByRole('textbox', { name: '本文', exact: true })).toHaveValue(text)
      await expectAvatarBesideField(dialog, '本文')
      await dialog.getByRole('button', { name: '閉じる', exact: true }).click()
      await expect(dialog).toBeHidden()
    })
    await test.step('イベントのモーダル', async () => {
      await openEvent(page)
      await expectAvatarBesideField(eventDialog(page), '説明')
    })
  })

  test('グループの固定欄でアイコンと本文欄が横に並ぶ', async ({ page }) => {
    await signUp(page)
    await createGroup(page, { name: newWord() })
    await expectAvatarBesideField(page.locator('[data-test="group-composer"]'), '本文')
  })
})

test('スマホ幅 320px の投稿モーダルでアイコンと本文欄が横に並ぶ', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await signUp(page)
  await openCompose(page)
  await expectAvatarBesideField(composeDialog(page), '本文')
})
