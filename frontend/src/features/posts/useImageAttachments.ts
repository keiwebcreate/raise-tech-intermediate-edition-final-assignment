import { computed, onScopeDispose, ref, shallowRef } from 'vue'

import { invalidImageReason, uploadFailureMessage } from './imageFile'
import { IMAGE_MAX_COUNT } from './postLimits'
import { uploadImage, type Media } from './postsApi'

export type AttachedImage = { key: string; url: string }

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
    if (closed || uploading.value || files.length === 0) return
    error.value = ''
    if (images.value.length + files.length > IMAGE_MAX_COUNT) {
      error.value = `画像は${IMAGE_MAX_COUNT}枚までです`
      return
    }

    uploading.value = true
    for (const file of files) {
      const invalid = invalidImageReason(file)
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
        error.value ||= uploadFailureMessage(failure) // その画像は付けずに、次を送る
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
