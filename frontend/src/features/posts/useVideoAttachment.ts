import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { toApiError } from '@/shared/api/errors'
import type { Media } from './postsApi'
import { putVideo, requestVideoUpload } from './videoApi'
import { videoFileError, videoLengthError } from './videoFile'

export type AttachedVideo = {
  url: string // 見本。新しい動画は手元のファイルの URL（blob:）、編集は今の動画の URL
  key: string | null // 送り終わるまで null
  status: 'checking' | 'uploading' | 'ready' | 'failed' | 'rejected'
  progress: number // 0〜100
}

export const ONE_VIDEO_MESSAGE = '動画は1本までです'

// 投稿の入力欄の動画（1本だけ）。選ぶとすぐに送る。initial は編集する投稿に付いている動画
export function useVideoAttachment(initial?: Media) {
  const video = shallowRef<AttachedVideo | null>(
    initial ? { url: initial.url, key: initial.key, status: 'ready', progress: 100 } : null,
  )
  const key = computed(() => (video.value?.status === 'ready' ? video.value.key : null))
  const changed = computed(() => video.value?.url !== initial?.url)
  const blocked = computed(() => video.value !== null && video.value.status !== 'ready')
  const error = ref('')

  let file: File | null = null // もう一度送るときに使う
  let generation = 0 // 今の試みの番号。違う番号の返事・進み具合・失敗は捨てる
  let controller: AbortController | null = null
  let closed = false // 部品がなくなったあとに、ファイルの選択が届くことがある

  // 進んでいる試みをやめる
  function cancel() {
    generation += 1
    controller?.abort()
    controller = null
  }

  // 見本を片付けて、空にする
  function discard() {
    cancel()
    if (video.value?.url.startsWith('blob:')) URL.revokeObjectURL(video.value.url)
    video.value = null
    file = null
  }

  function patch(change: Partial<AttachedVideo>) {
    if (video.value) video.value = { ...video.value, ...change }
  }

  // 送り先をもらって、S3 へ送る。自動では送り直さない
  async function upload(target: File) {
    const attempt = generation
    controller = new AbortController()
    const { signal } = controller
    patch({ status: 'uploading', progress: 0 })

    let destination: { key: string; uploadUrl: string }
    try {
      destination = await requestVideoUpload(target.size)
    } catch (failure) {
      if (attempt !== generation) return
      const { status, fieldErrors, message } = toApiError(failure)
      if (status === null || status >= 500) {
        patch({ status: 'failed' })
        return
      }
      discard()
      error.value = fieldErrors.size ?? message
      return
    }
    if (attempt !== generation) return

    try {
      await putVideo(
        destination.uploadUrl,
        target,
        (progress) => {
          if (attempt === generation) patch({ progress })
        },
        signal,
      )
    } catch {
      // S3 の失敗は、どれも「もう一度送る」。
      // エラーの中身には送り先の URL が入るので、受け取らず、ログにも出さない
      if (attempt === generation) patch({ status: 'failed' })
      return
    }
    if (attempt === generation) patch({ status: 'ready', key: destination.key, progress: 100 })
  }

  async function add(selected: File) {
    if (closed) return
    if (video.value && video.value.status !== 'rejected') {
      error.value = ONE_VIDEO_MESSAGE
      return
    }
    const invalid = videoFileError(selected)
    if (invalid) {
      error.value = invalid // 断られた見本があれば、そのまま
      return
    }

    error.value = ''
    discard()
    file = selected
    const attempt = generation
    const url = URL.createObjectURL(selected)
    // 長さを待つ間に、動画なしで投稿されないように、先に見本を置く
    video.value = { url, key: null, status: 'checking', progress: 0 }

    const lengthError = await videoLengthError(url)
    if (attempt !== generation) return
    if (lengthError) {
      discard()
      error.value = lengthError
      return
    }
    await upload(selected)
  }

  async function retry() {
    if (closed) return
    if (video.value?.status !== 'failed' || !file) return
    error.value = ''
    cancel()
    await upload(file)
  }

  // サーバーに断られた（一時置き場の動画は消されるので、同じキーでは送り直せない）
  function reject() {
    if (video.value?.status === 'ready') patch({ status: 'rejected', key: null })
  }

  function remove() {
    discard()
    error.value = ''
  }

  function clearError() {
    error.value = ''
  }

  // 人が替わったら、前の人の動画を残さない。返事が届かないことがある（client.ts）ので、待たずに消す
  const auth = useAuthStore()
  watch(() => auth.user?.id, remove, { flush: 'sync' })
  onScopeDispose(() => {
    closed = true
    remove()
  })

  // reset は、投稿できたあとに空にする
  return {
    video,
    key,
    changed,
    blocked,
    error,
    add,
    retry,
    reject,
    remove,
    reset: remove,
    clearError,
  }
}
