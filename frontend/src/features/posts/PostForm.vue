<script setup lang="ts">
import { computed, ref } from 'vue'

import { useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { countCharacters, trimContent } from '@/shared/text'
import { emitPostEvent } from './postEvents'
import { createPost, updatePost, type Post } from './postsApi'

// 投稿の入力欄（タイムラインの上の欄と、M-01 で共用）。post があれば編集
const props = defineProps<{ post?: Post }>()
const emit = defineEmits<{ done: [] }>()

const MAX_LENGTH = 280

const snackbar = useSnackbarStore()
// 作成と編集で失敗の文言が違う。この部品は開くたびに作り直す（中で切り替えない）
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: props.post
    ? SAVE_FAILED_MESSAGE
    : '投稿に失敗しました。時間をおいて再度お試しください',
})

const initial = props.post?.content ?? ''
const content = ref(initial)
const trimmed = computed(() => trimContent(content.value))
const remaining = computed(() => MAX_LENGTH - countCharacters(trimmed.value))
const canSubmit = computed(() => trimmed.value !== '' && remaining.value >= 0)

function onSubmit() {
  if (!canSubmit.value) return
  return submit({}, async () => {
    if (props.post) {
      const saved = await updatePost(props.post.id, content.value)
      emitPostEvent({ type: 'updated', post: saved })
      snackbar.show('投稿を更新しました')
    } else {
      const created = await createPost(content.value)
      emitPostEvent({ type: 'created', post: created })
      snackbar.show('投稿しました')
      content.value = ''
    }
    emit('done')
  })
}

// 閉じる前の確認に使う
defineExpose({ dirty: computed(() => content.value !== initial), submitting })
</script>

<template>
  <form ref="form" novalidate @submit.prevent="onSubmit">
    <v-alert v-if="message" type="error" variant="tonal" class="mb-3">{{ message }}</v-alert>
    <v-textarea
      v-model="content"
      name="content"
      aria-label="本文"
      placeholder="いまどうしてる？"
      variant="plain"
      rows="3"
      auto-grow
      :readonly="submitting"
      :error-messages="errors.content"
      hide-details="auto"
    />
    <div class="tools">
      <span
        class="remaining"
        data-test="remaining"
        :class="{ warning: remaining >= 0 && remaining <= 20, over: remaining < 0 }"
      >
        残り {{ remaining }}
      </span>
      <v-btn
        type="submit"
        color="primary"
        rounded="pill"
        :loading="submitting"
        :disabled="submitting || !canSubmit"
      >
        {{ post ? '保存する' : '投稿する' }}
      </v-btn>
    </div>
  </form>
</template>

<style scoped>
.tools {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 16px;
}
.remaining {
  font-size: 0.8125rem;
}
.remaining.warning {
  color: #8a6100;
  font-weight: 700;
}
.remaining.over {
  color: rgb(var(--v-theme-error));
  font-weight: 700;
}
</style>
