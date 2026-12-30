import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import type { AttachedBook } from '@/features/books/booksApi'
import type { EventFormFields } from '@/features/events/eventForm'
import type { GroupOption } from '@/features/groups/groupsApi'
import type { DroppedPlace } from './placeHint'
import type { Post, PostDetail } from './postsApi'

// 新しい投稿に、はじめから入れておくもの（本のページから開いたときの本など）
export type ComposerDraft = {
  book?: AttachedBook
  content?: string
  notice?: string
  group?: GroupOption // はじめの出す場所。なければ自分のタイムライン
  kind?: 'normal' | 'event' // はじめの投稿の種類。なければ「ふつう」
  event?: EventFormFields // はじめのイベントの欄（複製）
  dropped?: DroppedPlace // はじめから外れているグループ（複製）。group とは一緒に入れない
}

// M-01（投稿・編集）の開け閉め。target があるあいだ開く。
// イベントを直すときは、URL の入っている詳細の形（PostDetail）で開く
export type ComposerTarget =
  ({ mode: 'create' } & ComposerDraft) | { mode: 'edit'; post: Post | PostDetail }

export const useComposerStore = defineStore('composer', () => {
  const target = shallowRef<ComposerTarget | null>(null)

  function openNew(draft: ComposerDraft = {}) {
    target.value = { mode: 'create', ...draft }
  }

  function openEdit(post: Post | PostDetail) {
    target.value = { mode: 'edit', post }
  }

  function close() {
    target.value = null
  }

  // ログアウト・期限切れ・別の人のログインで、必ず空にする（前の人の下書きを見せない）
  const auth = useAuthStore()
  watch(() => auth.user?.id, close, { flush: 'sync' })

  return { target, openNew, openEdit, close }
})
