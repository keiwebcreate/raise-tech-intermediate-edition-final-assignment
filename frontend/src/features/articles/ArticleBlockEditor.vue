<script setup lang="ts">
import { mdiArrowDown, mdiArrowUp, mdiClose } from '@mdi/js'
import { computed } from 'vue'

import { useBrokenImages } from '@/features/posts/useBrokenImages'
import { BLOCK_LABELS, type DraftBlock } from './articleForm'

// 書く画面のブロック1つ（article.md 3.1・4.1）。並びは持たず、したいことを親に知らせるだけ。
// error はサーバーや画面の確かめで分かった誤り。showControls が偽でも上の段の高さは残す
// （出したときに、下の文がずれないように）
const props = defineProps<{
  block: DraftBlock
  index: number
  last: boolean
  error?: string
  disabled: boolean
  pickDisabled: boolean
  showControls: boolean
}>()
const emit = defineEmits<{
  update: [text: string]
  move: [step: -1 | 1]
  remove: []
  pick: []
  activate: []
}>()

const label = computed(() => BLOCK_LABELS[props.block.type])
const { isBroken, markBroken } = useBrokenImages()
</script>

<template>
  <div
    class="block"
    :class="{ quote: block.type === 'quote' }"
    role="group"
    :aria-label="`${label}（${index + 1}番目）`"
    data-test="block-editor"
    :data-block-id="block.id"
    @focusin="emit('activate')"
    @click="emit('activate')"
  >
    <div class="head">
      <span class="label">{{ label }}</span>
      <div v-if="showControls" class="controls">
        <v-btn
          :icon="mdiArrowUp"
          variant="text"
          size="small"
          aria-label="上へ"
          data-test="move-up"
          :disabled="disabled || index === 0"
          @click="emit('move', -1)"
        />
        <v-btn
          :icon="mdiArrowDown"
          variant="text"
          size="small"
          aria-label="下へ"
          data-test="move-down"
          :disabled="disabled || last"
          @click="emit('move', 1)"
        />
        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          aria-label="消す"
          data-test="remove-block"
          :disabled="disabled"
          @click="emit('remove')"
        />
      </div>
    </div>

    <div
      v-if="block.type === 'image'"
      class="image"
      :aria-busy="block.slot.uploading ? 'true' : undefined"
    >
      <template v-if="block.slot.image">
        <p v-if="isBroken(block.slot.image.url)" class="broken">画像を表示できません</p>
        <img v-else :src="block.slot.image.url" alt="" @error="markBroken(block.slot.image.url)" />
      </template>
      <v-btn
        variant="outlined"
        color="primary"
        size="small"
        data-test="pick-block-image"
        :loading="block.slot.uploading"
        :disabled="disabled || pickDisabled"
        @click="emit('pick')"
      >
        画像を変える
      </v-btn>
      <v-text-field
        class="caption"
        label="説明"
        density="comfortable"
        :model-value="block.caption"
        :disabled="disabled"
        hide-details
        @update:model-value="emit('update', $event)"
        @keydown.enter.prevent
      />
      <p v-if="block.slot.error || error" role="alert" class="error">
        {{ block.slot.error || error }}
      </p>
    </div>

    <v-text-field
      v-else-if="block.type === 'heading'"
      class="heading"
      :name="`blocks.${index}`"
      :aria-label="label"
      :model-value="block.text"
      :disabled="disabled"
      :error-messages="error"
      hide-details="auto"
      @update:model-value="emit('update', $event)"
      @keydown.enter.prevent
    />
    <v-textarea
      v-else
      :name="`blocks.${index}`"
      :aria-label="label"
      :placeholder="block.type === 'list' ? '1行に1つずつ書く' : undefined"
      :model-value="block.text"
      variant="outlined"
      color="primary"
      rows="2"
      auto-grow
      :disabled="disabled"
      :error-messages="error"
      hide-details="auto"
      @update:model-value="emit('update', $event)"
    />
  </div>
</template>

<style scoped>
.block {
  padding: 4px 0;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px; /* ↑ ↓ × がないときも同じ高さ */
}
.label {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
}
.controls {
  display: flex;
  gap: 4px;
}
.quote :deep(.v-textarea) {
  padding-left: 12px;
  border-left: 3px solid rgb(var(--v-theme-primary));
}
.heading :deep(input) {
  font-size: 1.125rem;
  font-weight: 700;
}
.image {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.image img {
  display: block;
  max-width: 100%;
  max-height: 240px;
  object-fit: contain;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}
.broken {
  margin: 0;
  font-size: 0.8125rem;
}
.caption {
  align-self: stretch;
}
.error {
  margin: 0;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
}
</style>
