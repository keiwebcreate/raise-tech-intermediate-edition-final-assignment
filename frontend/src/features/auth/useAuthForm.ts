import { nextTick, ref, useTemplateRef } from 'vue'

import { toApiError } from '@/shared/api/errors'

// ログインと新規登録の画面で同じ動き：二重に送らない・誤りを欄の下に出す・最初の誤りの欄へ移る
export function useAuthForm() {
  const form = useTemplateRef<HTMLFormElement>('form')
  const errors = ref<Record<string, string>>({})
  const message = ref('') // どの欄にも結び付かない失敗
  const submitting = ref(false)

  async function focusFirstError() {
    await nextTick()
    const name = Object.keys(errors.value)[0]
    form.value?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.focus()
  }

  async function submit(
    invalid: Record<string, string>,
    send: () => Promise<void>,
    onFailure: (status: number | null) => void = () => {},
  ) {
    if (submitting.value) return
    errors.value = invalid
    message.value = ''
    if (Object.keys(invalid).length > 0) return focusFirstError()

    submitting.value = true
    try {
      await send()
    } catch (error) {
      const failure = toApiError(error)
      errors.value = failure.fieldErrors
      if (Object.keys(failure.fieldErrors).length > 0) await focusFirstError()
      else message.value = failure.message
      onFailure(failure.status)
    } finally {
      submitting.value = false
    }
  }

  return { errors, message, submitting, submit }
}

// 日本語の変換を確定する Enter で、フォームを送らない
export function ignoreComposingEnter(event: KeyboardEvent) {
  if (event.isComposing) event.preventDefault()
}
