// 「複製」：元を読んで、写した M-01 を開く（event.md 4.11）
import { onBeforeUnmount, ref, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { useComposerStore } from '@/features/posts/composerStore'
import { COPY_DROPPED_MESSAGE } from '@/features/posts/placeHint'
import { emitPostEvent } from '@/features/posts/postEvents'
import { toApiError, type ApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { fromCopy } from './eventForm'
import { fetchEventCopy, type EventCopy } from './eventsApi'

// onOpen は、M-01 を開いたとき
export function useEventCopy(options: { onOpen?: (postId: number) => void } = {}) {
  const auth = useAuthStore()
  const composer = useComposerStore()
  const snackbar = useSnackbarStore()
  const copyingId = ref<number | null>(null) // 読んでいる投稿の id
  let asked = 0 // 何回目の読み込みか

  // 待っている返事を、成功も失敗も使わない
  function cancel() {
    asked += 1
    copyingId.value = null
  }

  // 人が替わると、返事が届かないことがある（client.ts）ので、待たずに消す
  watch(() => auth.user?.id, cancel, { flush: 'sync' })
  onBeforeUnmount(cancel)

  async function copy(postId: number) {
    if (copyingId.value !== null || composer.target !== null) return
    asked += 1
    const current = asked
    copyingId.value = postId
    // 待つ間に取りやめた・別の M-01 が開いた（書きかけは差し替えない）
    const stale = () => current !== asked || composer.target !== null
    try {
      const source = await fetchEventCopy(postId)
      if (stale()) return
      open(source)
      options.onOpen?.(postId)
    } catch (error) {
      if (!stale()) failed(postId, toApiError(error))
    } finally {
      if (current === asked) copyingId.value = null
    }
  }

  function open(source: EventCopy) {
    const { content, book, group, groupPostable } = source
    // 元のグループに投稿できなければ、自分のタイムラインにして、そのことを出す
    const place =
      group &&
      (groupPostable
        ? { group }
        : { dropped: { id: group.id, from: group.name, message: COPY_DROPPED_MESSAGE } })
    composer.openNew({
      kind: 'event',
      content,
      ...(book && { book }),
      event: fromCopy(source),
      ...place,
    })
  }

  // 401 は、共通の処理がログイン画面へ送るので、何も出さない
  function failed(postId: number, { status, code, message }: ApiError) {
    if (status === 401) return
    const gone = code === 'POST_NOT_FOUND'
    snackbar.show(gone || code === 'USER_CHANGED' ? message : '読み込みに失敗しました')
    if (gone) emitPostEvent({ type: 'deleted', id: postId })
  }

  return { copyingId, copy, cancel }
}
