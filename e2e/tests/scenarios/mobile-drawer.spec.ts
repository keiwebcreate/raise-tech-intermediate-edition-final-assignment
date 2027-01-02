import { expect, test } from '@playwright/test'

import { newUser, signUp } from '../../fixtures/user.ts'

test.use({ viewport: { width: 320, height: 640 } })

test('320px の引き出しを長い表示名と重ならないボタンで閉じ、フォーカスが戻る', async ({ page }) => {
  const name = 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWX'
  await signUp(page, { ...newUser(), displayName: name })

  const open = page.getByRole('button', { name: 'メニューを開く', exact: true })
  const drawer = page.locator('[aria-label="アカウント"]')
  const close = drawer.getByRole('button', { name: '閉じる', exact: true })
  const displayName = drawer.getByText(name, { exact: true })
  await open.press('Enter')
  await expect(close).toBeInViewport({ ratio: 1 })
  await expect(displayName).toBeInViewport({ ratio: 1 })

  const nameElement = await displayName.elementHandle()
  const { buttonBottom, nameTop } = await close.evaluate(
    (button, label) => ({
      buttonBottom: button.getBoundingClientRect().bottom,
      nameTop: label.getBoundingClientRect().top,
    }),
    nameElement,
  )
  expect(buttonBottom).toBeLessThanOrEqual(nameTop)

  await close.click()
  await expect(drawer).not.toBeInViewport()
  await expect(open).toBeFocused()
})
