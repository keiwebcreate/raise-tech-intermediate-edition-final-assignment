<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { computed, ref, useTemplateRef, watch } from 'vue'

import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useComposerStore } from './composerStore'
import PostForm from './PostForm.vue'

// 投稿・編集のモーダル（M-01）。composerStore の target があるあいだ開く。スマホは全画面
const composer = useComposerStore()
const { isMobile } = useScreenWidth()
const form = useTemplateRef<InstanceType<typeof PostForm>>('postForm')
const confirming = ref(false)

const editing = computed(() =>
  composer.target?.mode === 'edit' ? composer.target.post : undefined,
)
const draft = computed(() => (composer.target?.mode === 'create' ? composer.target : undefined))

watch(
  () => composer.target,
  () => (confirming.value = false),
)

// 送っているあいだは閉じない。書きかけがあれば確かめる
function requestClose() {
  if (form.value?.submitting) return
  if (form.value?.dirty) confirming.value = true
  else composer.close()
}

function discard() {
  confirming.value = false
  composer.close()
}
</script>

<template>
  <v-dialog
    :model-value="composer.target !== null"
    :fullscreen="isMobile"
    max-width="600"
    scrollable
    :aria-label="editing ? '投稿の編集' : '新しい投稿'"
    @update:model-value="(value) => !value && requestClose()"
  >
    <v-card v-if="composer.target">
      <div class="head">
        <v-btn
          :icon="mdiClose"
          variant="text"
          aria-label="閉じる"
          data-test="close"
          @click="requestClose"
        />
      </div>
      <v-card-text>
        <PostForm
          ref="postForm"
          :post="editing"
          :initial-book="draft?.book"
          :initial-content="draft?.content"
          :notice="draft?.notice"
          @done="composer.close()"
        />
      </v-card-text>
    </v-card>
  </v-dialog>

  <ConfirmDialog
    v-model="confirming"
    message="編集内容を破棄しますか？"
    confirm-label="破棄する"
    danger
    @confirm="discard"
  />
</template>

<style scoped>
.head {
  padding: 4px 8px 0;
}
</style>
