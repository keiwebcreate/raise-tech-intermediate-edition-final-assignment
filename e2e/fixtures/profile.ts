import { expect, type Page } from '@playwright/test'

// パソコン・タブレットは左のメニュー、スマホは下のメニューか引き出し
export async function openFromMenu(page: Page, name: 'ホーム' | 'プロフィール' | '設定') {
  const openDrawer = page.getByRole('button', { name: 'メニューを開く' })
  if (name !== 'ホーム' && (await openDrawer.isVisible())) await openDrawer.click()
  await page.getByRole('link', { name, exact: true }).click()
}

// はみ出しを確かめるための、長い表示名（50文字）と自己紹介（160文字）
export const LONG_NAME = 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWX'
export const LONG_BIO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
  .repeat(4)
  .slice(0, 160)

export const saveButton = (page: Page) => page.getByRole('button', { name: '保存する' })

// 編集の画面で画像を選ぶ（送り終わるまで待つ）。画像は、画面の一部を撮った PNG
export async function chooseIcon(page: Page) {
  const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } })
  const uploaded = page.waitForResponse((response) => response.url().endsWith('/api/media/icons'))
  await page
    .getByLabel('アイコンの画像')
    .setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer })
  expect((await uploaded).ok()).toBe(true)
  await expect(saveButton(page)).toBeEnabled()
}

export async function save(page: Page) {
  await saveButton(page).click()
  await expect(page.getByText('プロフィールを更新しました')).toBeVisible()
}

// 画像が置き場（S3）から実際に読めたかは、画像の幅で確かめる
export async function expectLoadedImage(image: ReturnType<Page['locator']>) {
  await expect(image).toBeVisible()
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0)
}
