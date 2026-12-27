import { ref } from 'vue'

import { toApiError } from '@/shared/api/errors'

const MAX_BYTES = 5 * 1024 * 1024

type Options = {
  // 選んだ画像を一時置き場へ送る。返るのは、保存で送るキーと、見本の URL
  upload: (file: File) => Promise<{ key: string; url: string }>
  // 選んだ・外したとき（その欄の前の誤りを消すなど）
  onChange?: () => void
}

// 画像を1枚だけ選ぶ欄（表紙・アイコン）。url は見本に出す画像、
// key は保存で送る値（undefined は「変えない」、null は「外す」）
export function useSingleImage({ upload, onChange }: Options) {
  const url = ref<string | null>(null)
  const key = ref<string | null | undefined>(undefined)
  const error = ref('')
  const uploading = ref(false)
  let original: string | null = null // もう付いている画像
  let request = 0 // 送っている間に閉じた・選び直したときの返事は使わない

  function reset(current: string | null) {
    request += 1
    original = current
    url.value = current
    key.value = undefined
    error.value = ''
    uploading.value = false
  }

  async function pick(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = '' // 同じファイルをもう一度選べるように
    if (!file) return
    error.value = ''
    onChange?.()
    if (file.size > MAX_BYTES) {
      error.value = '画像は5MBまでです'
      return
    }

    const current = ++request
    uploading.value = true
    try {
      const uploaded = await upload(file)
      if (current !== request) return
      key.value = uploaded.key
      url.value = uploaded.url
    } catch (thrown) {
      if (current !== request) return
      const failure = toApiError(thrown)
      // 返事がない（通信が切れた）・サーバーの失敗は、送る途中の失敗として出す（book.md 6章）
      const sendFailed = failure.status === null || failure.status >= 500
      error.value =
        failure.fieldErrors.file ?? (sendFailed ? '画像の送信に失敗しました' : failure.message)
    } finally {
      if (current === request) uploading.value = false
    }
  }

  function remove() {
    url.value = null
    // もう付いている画像を外すときだけ null を送る
    key.value = original ? null : undefined
    error.value = ''
    onChange?.()
  }

  return { url, key, error, uploading, pick, remove, reset }
}
