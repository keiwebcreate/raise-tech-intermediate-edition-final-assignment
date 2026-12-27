<script setup lang="ts">
import { nextTick, ref, shallowRef } from 'vue'

import ImageViewer from './ImageViewer.vue'
import type { Media } from './postsApi'

// 投稿に付いた画像の並び（post.md 4.2）。押すと大きく表示する。
// ボタンにしてあるので、カードの詳細への移動とはぶつからない
defineProps<{ media: Media[] }>()

const shown = ref<number | null>(null) // 大きく表示している画像の番号
// 読めなかった URL（期限の1時間が切れたなど）。読み直して URL が変われば、また試す
const broken = shallowRef(new Set<string>())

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

function markBroken(url: string) {
  broken.value = new Set(broken.value).add(url)
}
</script>

<template>
  <div class="grid" :class="`count-${media.length}`" data-test="media-grid">
    <button
      v-for="(item, index) in media"
      :key="item.key"
      type="button"
      class="cell"
      data-test="media"
      @click="show(index, $event)"
    >
      <span v-if="broken.has(item.url)" class="broken">画像を表示できません</span>
      <img v-else :src="item.url" :alt="`画像${index + 1}`" @error="markBroken(item.url)" />
    </button>
  </div>
  <ImageViewer :media="media" :index="shown" @move="shown = $event" @close="close" />
</template>

<style scoped>
.grid {
  display: grid;
  gap: 2px;
  margin-top: 8px;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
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
  height: 100%;
  min-height: 96px;
  padding: 8px;
  font-size: 0.8125rem;
}
</style>
