<script setup lang="ts">
import { mdiClose } from '@mdi/js'

import { useScreenWidth } from '@/shared/layout/useScreenWidth'

// 記事を書く画面の上の帯（screen-design.md 4.6）。AppLayout の帯は出さない（meta.ownBar）。
// 右のボタンは初めの slot、帯の下の文（送れなかった理由）は below に出す。上に固定するので、
// いちばん下までスクロールしていても見える
defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()

const { isMobile } = useScreenWidth()
</script>

<template>
  <div class="editor-bar">
    <div class="row">
      <v-btn
        :icon="mdiClose"
        variant="text"
        size="small"
        aria-label="閉じる"
        data-test="close-editor"
        @click="emit('close')"
      />
      <!-- スマホは狭いので見せないが、読み上げには残す -->
      <h1 :class="{ 'd-sr-only': isMobile }">{{ title }}</h1>
      <div class="actions">
        <slot />
      </div>
    </div>
    <slot name="below" />
  </div>
</template>

<style scoped>
.editor-bar {
  position: sticky;
  top: 0;
  z-index: 2;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 56px;
  padding: 0 8px;
}
h1 {
  overflow: hidden;
  min-width: 0;
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
/* 「下書き保存」と「公開する」を1段に収める */
@media (max-width: 359px) {
  .row,
  .actions {
    gap: 4px;
  }
  .row {
    padding: 0 4px;
  }
}
</style>
