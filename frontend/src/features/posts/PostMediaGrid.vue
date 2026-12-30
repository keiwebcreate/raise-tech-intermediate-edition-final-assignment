<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'

import ImageViewer from './ImageViewer.vue'
import type { Media } from './postsApi'
import { useBrokenImages } from './useBrokenImages'

// 投稿に付いた画像の並びか、動画1本（post.md 4.2）。画像は押すと大きく表示する。
// 画像はボタン、動画は <video> なので、カードの詳細への移動とはぶつからない
const props = defineProps<{ media: Media[] }>()
const video = computed(() => props.media.find((item) => item.type === 'video'))

const shown = ref<number | null>(null) // 大きく表示している画像の番号
const { isBroken, markBroken } = useBrokenImages()

// 開くボタンを Vuetify に渡していないので、閉じたあとのフォーカスは自分で戻す
let returnTo: HTMLElement | null = null

function show(index: number, event: Event) {
  returnTo = event.currentTarget as HTMLElement
  shown.value = index
}

async function close() {
  shown.value = null
  await nextTick()
  returnTo?.focus({ preventScroll: true })
}
</script>

<template>
  <template v-if="video">
    <div v-if="isBroken(video.url)" class="broken frame" data-test="video-broken">
      動画を表示できません
    </div>
    <!-- <source> は使わない（読めなかった知らせが <video> に届かないため） -->
    <video
      v-else
      class="video frame"
      controls
      playsinline
      preload="metadata"
      :src="video.url"
      aria-label="投稿の動画"
      data-test="post-video"
      @error="markBroken(video.url)"
    />
  </template>
  <template v-else>
    <div class="grid frame" :class="`count-${media.length}`" data-test="media-grid">
      <button
        v-for="(item, index) in media"
        :key="item.key"
        type="button"
        class="cell"
        data-test="media"
        @click="show(index, $event)"
      >
        <span v-if="isBroken(item.url)" class="broken">画像を表示できません</span>
        <img v-else :src="item.url" :alt="`画像${index + 1}`" @error="markBroken(item.url)" />
      </button>
    </div>
    <ImageViewer :media="media" :index="shown" @move="shown = $event" @close="close" />
  </template>
</template>

<style scoped>
/* 画像の並びと動画の枠 */
.frame {
  margin-top: 8px;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
}
.grid {
  display: grid;
  gap: 2px;
}
/* 画像1枚と同じ大きさ。縦長の動画は左右が黒くなる。読む前にも場所を取る */
.video {
  display: block;
  width: 100%;
  max-height: 510px;
  aspect-ratio: auto 16 / 9;
  background: #000;
}
.video:focus-visible {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: -3px;
}
.cell {
  position: relative;
  min-width: 0;
  min-height: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: rgba(var(--v-theme-on-surface), 0.04);
  cursor: zoom-in;
}
.cell:focus-visible {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: -3px;
}
/* 1枚は、切り取らずに大きく */
.count-1 img {
  display: block;
  width: 100%;
  max-height: 510px;
  object-fit: contain;
}
/* 2枚から4枚は、同じ形の枠に収める（大きな表示では全体が見える） */
.count-2,
.count-3,
.count-4 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  aspect-ratio: 16 / 9;
}
.count-3,
.count-4 {
  grid-template-rows: repeat(2, minmax(0, 1fr));
}
.count-3 .cell:first-child {
  grid-row: span 2;
}
.count-2 img,
.count-3 img,
.count-4 img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.broken {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 96px;
  padding: 8px;
  font-size: 0.8125rem;
}
/* 画像のマスは高さいっぱい。動画の枠には付けない（本文の列の高さまで伸びて、下の行が次の投稿に重なる） */
.cell .broken {
  height: 100%;
}
</style>
