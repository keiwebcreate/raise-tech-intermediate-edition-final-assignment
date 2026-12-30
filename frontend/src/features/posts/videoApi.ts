import axios from 'axios'

import { api } from '@/shared/api/client'
import { VIDEO_TYPE } from './postLimits'

// 動画の送信（post.md 7.1）。大きいので、サーバーを通さず S3 へ直接送る

// 送り先をもらう。共通の api を使う（Cookie・CSRF・X-User-Id が付く）
export async function requestVideoUpload(
  size: number,
): Promise<{ key: string; uploadUrl: string }> {
  const { data } = await api.post<{ key: string; uploadUrl: string }>('/media/videos', { size })
  return data
}

// S3 へは、共通の api を使わない（Cookie・CSRF・利用者の ID を、よその場所へ送らない）
const storage = axios.create({ withCredentials: false, withXSRFToken: false })

// S3 へ直接送る。onProgress には 0〜100 の整数。
// uploadUrl は持っていれば誰でも送れるので、ここで使うほかは、どこにも残さない
export async function putVideo(
  uploadUrl: string,
  file: File,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<void> {
  await storage.put(uploadUrl, file, {
    headers: { 'Content-Type': VIDEO_TYPE }, // 署名に入っている種類。file.type は使わない
    signal,
    onUploadProgress: ({ loaded, total }) => {
      if (total) onProgress(Math.floor((loaded * 100) / total))
    },
  })
}
