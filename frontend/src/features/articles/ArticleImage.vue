<script setup lang="ts">
import { useBrokenImages } from '@/features/posts/useBrokenImages'

// 記事の全文の画像1枚（見出し画像と本文の画像）。押すと大きく表示する。
// index は、記事の中の画像の並びの何番目か（0 から）
defineProps<{ url: string; index: number }>()
const emit = defineEmits<{ show: [event: Event] }>()

const { isBroken, markBroken } = useBrokenImages()
</script>

<template>
  <button
    type="button"
    class="article-image"
    data-test="article-image"
    @click="emit('show', $event)"
  >
    <span v-if="isBroken(url)" class="broken">画像を表示できません</span>
    <img v-else :src="url" :alt="`画像${index + 1}`" @error="markBroken(url)" />
  </button>
</template>

<style scoped>
/* 投稿の画像が1枚のときと同じ（切り取らずに大きく） */
.article-image {
  display: block;
  width: 100%;
  padding: 0;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  cursor: zoom-in;
}
.article-image:focus-visible {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: -3px;
}
img {
  display: block;
  width: 100%;
  max-height: 510px;
  object-fit: contain;
}
.broken {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 96px;
  padding: 8px;
  font-size: 0.8125rem;
}
</style>
