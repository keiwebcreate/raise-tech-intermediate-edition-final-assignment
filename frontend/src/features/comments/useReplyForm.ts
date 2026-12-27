import { nextTick, ref, shallowRef, watch } from 'vue'

import type { Comment } from './commentsApi'

type Form = { focus: () => void; dirty: boolean; submitting: boolean }
type Target = { comment: Comment; button: HTMLElement }

// 返信の入力欄は、一度に1つだけ（comment.md 4.5）。
// 書きかけのまま閉じる・別の欄へ移るときは、確かめる。送っているあいだは閉じない
export function useReplyForm(form: () => Form | undefined) {
  const target = shallowRef<Target | null>(null)
  const confirming = ref(false)
  let next: Target | null = null // 破棄したら開く欄。null は閉じるだけ
  let discarded = false

  const focusInput = async () => {
    await nextTick()
    form()?.focus()
  }

  function show(value: Target) {
    target.value = value
    void focusInput()
  }

  // 閉じて、「返信」へフォーカスを戻す
  async function close() {
    const button = target.value?.button
    target.value = null
    await nextTick()
    button?.focus({ preventScroll: true })
  }

  function ask(value: Target | null) {
    next = value
    discarded = false
    confirming.value = true
  }

  function open(comment: Comment, button: HTMLElement) {
    const value = { comment, button }
    if (target.value?.comment.id === comment.id) return void focusInput()
    if (form()?.submitting) return
    if (target.value && form()?.dirty) ask(value)
    else show(value)
  }

  function cancel() {
    if (form()?.submitting) return
    if (form()?.dirty) ask(null)
    else void close()
  }

  function discard() {
    discarded = true
    confirming.value = false
  }

  // 確認を閉じたあと：破棄したら次へ、やめたら書いていた欄へ
  watch(confirming, async (open) => {
    if (open || !target.value) return
    await nextTick()
    if (!discarded) form()?.focus()
    else if (next) show(next)
    else void close()
    discarded = false
  })

  // 送れた。その欄がまだ開いていれば、閉じる
  function sent(id: number) {
    if (target.value?.comment.id === id) void close()
  }

  // 返信先が消えたら、確かめずに閉じる
  function drop(isRemoved: (comment: Comment) => boolean) {
    if (next && isRemoved(next.comment)) next = null
    if (!target.value || !isRemoved(target.value.comment)) return
    target.value = null
    confirming.value = false
  }

  return { target, confirming, open, cancel, discard, sent, drop }
}
