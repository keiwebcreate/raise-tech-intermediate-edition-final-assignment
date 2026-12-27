<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'

import { useForm } from '@/shared/form/useForm'
import RemainingCount from '@/shared/RemainingCount.vue'
import { createRequestKey } from '@/shared/requestKey'
import { countCharacters, trimContent } from '@/shared/text'
import { COMMENT_MAX_LENGTH } from './commentsApi'

// コメントの入力欄（comment.md 4.1）。送り先は send で渡す。返信の入力欄でも使う
const props = defineProps<{
  label: string // 読み上げ用の名前
  placeholder: string
  submitLabel: string
  send: (content: string, requestKey: string) => Promise<void> // requestKey は送り直しの番号
}>()

const requestKey = createRequestKey()
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: 'コメントに失敗しました。時間をおいて再度お試しください',
})

const content = ref('')
const trimmed = computed(() => trimContent(content.value))
const remaining = computed(() => COMMENT_MAX_LENGTH - countCharacters(trimmed.value))
const canSubmit = computed(() => trimmed.value !== '' && remaining.value >= 0)

function onSubmit() {
  if (!canSubmit.value) return
  return submit({}, async () => {
    await props.send(content.value, requestKey.keyFor(content.value))
    requestKey.clear()
    content.value = '' // 失敗したときは、ここに来ないので、書いた文は残る
  })
}

const textarea = useTemplateRef<HTMLElement>('textarea')

defineExpose({
  focus: () => (textarea.value as unknown as { focus: () => void } | null)?.focus(),
  dirty: computed(() => trimmed.value !== ''), // 空白だけは、書きかけと数えない
  submitting,
})
</script>

<template>
  <form ref="form" novalidate @submit.prevent="onSubmit">
    <v-alert v-if="message" type="error" variant="tonal" class="mb-3">{{ message }}</v-alert>
    <v-textarea
      ref="textarea"
      v-model="content"
      name="content"
      :aria-label="label"
      :placeholder="placeholder"
      variant="outlined"
      density="compact"
      rows="2"
      auto-grow
      :readonly="submitting"
      :error-messages="errors.content"
      hide-details="auto"
    />
    <div class="tools">
      <RemainingCount :remaining="remaining" />
      <slot name="actions" />
      <v-btn
        type="submit"
        color="primary"
        rounded="pill"
        :loading="submitting"
        :disabled="submitting || !canSubmit"
      >
        {{ submitLabel }}
      </v-btn>
    </div>
  </form>
</template>

<style scoped>
.tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 16px;
  margin-top: 8px;
}
</style>
