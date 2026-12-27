<script setup lang="ts">
import { useComposerStore } from '@/features/posts/composerStore'
import { POST_MAX_LENGTH } from '@/features/posts/postLimits'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { countCharacters, trimContent } from '@/shared/text'
import { useReadSuggestionStore } from './readSuggestionStore'

// 読了のときの投稿のおすすめ（BK-05。book.md 5.5）
const suggestion = useReadSuggestionStore()
const composer = useComposerStore()

function startPost() {
  const entry = suggestion.entry
  if (!entry) return
  suggestion.clear()

  const { id, title, authors } = entry.book
  const book = { id, title, authors }
  // 「自分だけ」の感想は、本文に入れない（そのまま公開の投稿に出てしまわないように）
  if (!entry.isPublic) {
    composer.openNew({ book, notice: '投稿はほかの人にも見えます' })
    return
  }
  const review = entry.review ?? ''
  const fits = countCharacters(trimContent(review)) <= POST_MAX_LENGTH
  composer.openNew({ book, content: review && fits ? review : undefined })
}
</script>

<template>
  <ConfirmDialog
    :model-value="suggestion.entry !== null"
    message="読み終えた感想を投稿しますか？"
    confirm-label="投稿する"
    cancel-label="あとで"
    @update:model-value="(value) => !value && suggestion.clear()"
    @confirm="startPost"
  />
</template>
