<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import CommentForm from './CommentForm.vue'

// 返信の入力欄（comment.md 4.5）。閉じてよいかは、呼ぶ側が決める
defineProps<{
  username: string // 返信先
  send: (content: string, requestKey: string) => Promise<void>
}>()
const emit = defineEmits<{ cancel: [] }>()

// 日本語の変換をやめる Esc では、閉じない。
// Safari は変換が終わってから keydown が来て isComposing が false になるので、keyCode 229 も見る
function onEscape(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  emit('cancel')
}

const form = useTemplateRef<InstanceType<typeof CommentForm>>('form')
const root = useTemplateRef<HTMLElement>('root')

defineExpose({
  focus: () => form.value?.focus(),
  dirty: computed(() => form.value?.dirty ?? false),
  submitting: computed(() => form.value?.submitting ?? false),
  hasFocus: () => root.value?.contains(document.activeElement) ?? false,
})
</script>

<template>
  <div ref="root" class="reply-form" data-test="reply-form" @keydown.esc="onEscape">
    <p class="to">返信先：@{{ username }}</p>
    <CommentForm
      ref="form"
      label="返信"
      placeholder="返信を入力"
      submit-label="返信する"
      :send="send"
    >
      <template #actions>
        <v-btn variant="text" rounded="pill" data-test="cancel-reply" @click="emit('cancel')">
          キャンセル
        </v-btn>
      </template>
    </CommentForm>
  </div>
</template>

<style scoped>
.reply-form {
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.to {
  margin: 0 0 8px;
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}
</style>
