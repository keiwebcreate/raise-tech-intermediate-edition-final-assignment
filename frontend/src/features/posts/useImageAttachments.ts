import { computed, onScopeDispose, ref, shallowRef } from 'vue'

import { toApiError } from '@/shared/api/errors'
import { IMAGE_MAX_BYTES, IMAGE_MAX_COUNT, IMAGE_TYPES } from './postLimits'
import { uploadImage, type Media } from './postsApi'

export type AttachedImage = { key: string; url: string }

// 送る前に画面で分かる誤り。サーバーでも確かめる（post.md 3章・5章）
function invalidReason(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return 'JPEG・PNG・WebP・GIF の画像を選んでください'
  if (file.size > IMAGE_MAX_BYTES) return '画像は1枚5MBまでです'
  return null
}

function uploadFailure(error: unknown): string {
  const failure = toApiError(error)
  // 返事がない（通信が切れた）・サーバーの失敗は、送る途中の失敗として出す（post.md 5章）
  const sendFailed = failure.status === null || failure.status >= 500
  return failure.fieldErrors.file ?? (sendFailed ? '画像の送信に失敗しました' : failure.message)
}

// 投稿の入力欄の画像。選んだときに1枚ずつ順に送る（サーバーの受け口をふさがないように）。
// initial は編集する投稿に付いている画像
export function useImageAttachments(initial: Media[] = []) {
  const images = shallowRef<AttachedImage[]>(initial.map(({ key, url }) => ({ key, url })))
  const keys = computed(() => images.value.map((image) => image.key))
  const initialKeys = keys.value.join()
  const changed = computed(() => keys.value.join() !== initialKeys)

  const uploading = ref(false)
  const error = ref('') // はじめの1つだけを出す
  let closed = false // 閉じたあとは、残りを送らず、届いた返事も使わない
  onScopeDispose(() => (closed = true))

  async function add(files: File[]) {
    if (uploading.value || files.length === 0) return
    error.value = ''
    if (images.value.length + files.length > IMAGE_MAX_COUNT) {
      error.value = `画像は${IMAGE_MAX_COUNT}枚までです`
      return
    }

    uploading.value = true
    for (const file of files) {
      const invalid = invalidReason(file)
      if (invalid) {
        error.value ||= invalid
        continue
      }
      try {
        const uploaded = await uploadImage(file)
        if (closed) return
        images.value = [...images.value, uploaded]
      } catch (failure) {
        if (closed) return
        error.value ||= uploadFailure(failure) // その画像は付けずに、次を送る
      }
    }
    uploading.value = false
  }

  function clearError() {
    error.value = ''
  }

  function remove(index: number) {
    images.value = images.value.filter((_, i) => i !== index)
    error.value = ''
  }

  // 投稿できたあと、上の入力欄を空にする
  function reset() {
    images.value = []
    error.value = ''
  }

  return { images, keys, changed, uploading, error, add, remove, reset, clearError }
}
