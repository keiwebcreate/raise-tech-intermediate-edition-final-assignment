import { nextTick, ref, useTemplateRef } from 'vue'

import { toApiError } from '@/shared/api/errors'

type Options = {
  // サーバーの中の失敗（500 台）のときに出す、その操作の文言（detailed-design.md 2.5）
  serverErrorMessage?: string
}

// フォームで同じ動き：二重に送らない・誤りを欄の下に出す・最初の誤りの欄へ移る。
// 使う側は、<form ref="form"> を書く
export function useForm({ serverErrorMessage }: Options = {}) {
  const form = useTemplateRef<HTMLFormElement>('form')
  const errors = ref<Record<string, string>>({})
  const message = ref('') // どの欄にも結び付かない失敗
  const submitting = ref(false)

  async function focusFirstError() {
    await nextTick()
    const name = Object.keys(errors.value)[0]
    form.value
      ?.querySelector<HTMLElement>(`input[name="${name}"], textarea[name="${name}"]`)
      ?.focus()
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
    let rejectedFields = false
    try {
      await send()
    } catch (error) {
      const failure = toApiError(error)
      errors.value = failure.fieldErrors
      rejectedFields = Object.keys(failure.fieldErrors).length > 0
      if (!rejectedFields) {
        const serverFailed = failure.status !== null && failure.status >= 500
        message.value = (serverFailed && serverErrorMessage) || failure.message
      }
      onFailure(failure.status)
    } finally {
      submitting.value = false
    }
    // 送っているあいだ押せなくした欄には移れないので、戻してから移る
    if (rejectedFields) await focusFirstError()
  }

  return { errors, message, submitting, submit }
}

// 日本語の変換を確定する Enter で、フォームを送らない
export function ignoreComposingEnter(event: KeyboardEvent) {
  if (event.isComposing) event.preventDefault()
}
