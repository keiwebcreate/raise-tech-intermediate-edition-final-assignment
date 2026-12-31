<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { computed, useTemplateRef } from 'vue'

import { useBrokenImages } from './useBrokenImages'
import type { AttachedVideo as Video } from './useVideoAttachment'

// 入力欄の動画の見本と、送る途中の様子。API は呼ばず、「外す」「もう一度送る」を呼ぶ側に知らせる。
// isNew は、編集ではじめから付いていた動画ではないこと。posting は、投稿を送っている間
const props = defineProps<{ video: Video; isNew: boolean; posting: boolean }>()
const emit = defineEmits<{ remove: []; retry: [] }>()

const { isBroken, markBroken } = useBrokenImages()
const removeButton = useTemplateRef<{ $el: HTMLElement }>('removeButton')

// 読み上げる文。％はここに入れない（変わるたびに読み上げられるため）
const status = computed(() => {
  if (props.video.status === 'checking') return '動画を確かめています'
  if (props.video.status === 'uploading') return '動画を送信しています'
  if (props.video.status !== 'ready' || !props.isNew) return ''
  // 「投稿する」のあとは、サーバーが動画を確かめる
  return props.posting ? '動画を確かめています。数秒かかることがあります' : '動画の準備ができました'
})

defineExpose({
  focusRemove: () => removeButton.value?.$el.focus({ preventScroll: true }),
})
</script>

<template>
  <div class="attached-video">
    <div class="preview">
      <div v-if="isBroken(video.url)" class="broken">動画を表示できません</div>
      <video
        v-else
        muted
        playsinline
        preload="metadata"
        :src="video.url"
        aria-label="選んだ動画"
        @error="markBroken(video.url)"
      />
      <v-btn
        ref="removeButton"
        :icon="mdiClose"
        size="x-small"
        class="remove-video"
        aria-label="動画を外す"
        data-test="remove-video"
        :disabled="posting"
        @click="emit('remove')"
      />
    </div>
    <div class="state">
      <p class="status" role="status" data-test="video-status">{{ status }}</p>
      <span v-if="video.status === 'uploading'">{{ video.progress }}%</span>
    </div>
    <v-progress-linear
      v-if="video.status === 'checking' || video.status === 'uploading'"
      :indeterminate="video.status === 'checking'"
      :model-value="video.progress"
      color="primary"
      aria-label="動画の送信の進み具合"
    />
    <div v-if="video.status === 'failed'" class="failed">
      <span role="alert" class="failed-text">動画の送信に失敗しました</span>
      <v-btn
        variant="text"
        color="primary"
        size="small"
        data-test="retry-video"
        @click="emit('retry')"
      >
        もう一度送る
      </v-btn>
    </div>
  </div>
</template>

<style scoped>
.attached-video {
  margin: 4px 0 8px;
}
.preview {
  position: relative;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}
/* 縦長の動画は左右が黒くなる。読む前にも場所を取る */
.preview video {
  display: block;
  width: 100%;
  max-height: 240px;
  aspect-ratio: auto 16 / 9;
  background: #000;
}
/* 外すボタンと重ならないように、文言は下に寄せる */
.broken {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  min-height: 96px;
  padding: 8px;
  font-size: 0.8125rem;
}
/* 画像の × と同じ形（押せる大きさの 24px は保つ） */
.remove-video {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 24px;
  height: 24px;
  font-size: 0.75rem;
}
.state {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  font-size: 0.8125rem;
}
.status {
  margin: 0;
}
.failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 8px;
  font-size: 0.8125rem;
}
.failed-text {
  color: rgb(var(--v-theme-error));
}
</style>
