import { expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export const videoFixture = (name: 'tiny.mp4' | 'too-long.mp4' | 'vp9.mp4' = 'tiny.mp4') =>
  fileURLToPath(new URL(name, import.meta.url))

export const VIDEO_SKIP_REASON =
  'この試験用ブラウザは、手元の動画（blob:）を読めない。実機で確かめる'

// 手元の動画を、そのブラウザが読めるか。アプリは選んだ直後に blob: の URL で長さを読み、
// 読めないと断る（videoFile.ts）ので、同じ形で調べる。
// Windows の試験用 WebKit は、HTTP の動画は読めるが、blob: の動画は読めない
export async function canPlayVideo(page: Page, name: 'tiny.mp4' | 'vp9.mp4' = 'tiny.mp4') {
  const data = (await readFile(videoFixture(name))).toString('base64')
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }))
    const video = document.createElement('video')
    try {
      return await new Promise<boolean>((resolve, reject) => {
        video.onloadedmetadata = () => resolve(true)
        video.onerror = () => resolve(false)
        // どちらも来ないのは、ブラウザの力ではなく不調。黙って飛ばさず、失敗にする
        setTimeout(() => reject(new Error('動画を読めるか分かりません')), 10_000)
        video.preload = 'metadata'
        video.src = url
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  }, data)
}

// ふつう・イベントの両方で使う。送り終わった表示まで、本物の MP4 を待つ。
export async function attachVideo(page: Page, name: 'tiny.mp4' | 'vp9.mp4' = 'tiny.mp4') {
  const dialog = page.getByRole('dialog', { name: /^(新しい投稿|投稿の編集)$/ })
  await dialog.getByLabel('動画を選ぶ', { exact: true }).setInputFiles(videoFixture(name))
  await expect(dialog.locator('[data-test="video-status"]')).toHaveText('動画の準備ができました')
}

export const postVideo = (card: Locator) => card.getByLabel('投稿の動画', { exact: true })
