import { expect, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

export const videoFixture = (name: 'tiny.mp4' | 'too-long.mp4' | 'vp9.mp4' = 'tiny.mp4') =>
  fileURLToPath(new URL(name, import.meta.url))

// ふつう・イベントの両方で使う。送り終わった表示まで、本物の MP4 を待つ。
export async function attachVideo(page: Page, name: 'tiny.mp4' | 'vp9.mp4' = 'tiny.mp4') {
  const dialog = page.getByRole('dialog', { name: /^(新しい投稿|投稿の編集)$/ })
  await dialog.getByLabel('動画を選ぶ', { exact: true }).setInputFiles(videoFixture(name))
  await expect(dialog.locator('[data-test="video-status"]')).toHaveText('動画の準備ができました')
}

export const postVideo = (card: Locator) => card.getByLabel('投稿の動画', { exact: true })
