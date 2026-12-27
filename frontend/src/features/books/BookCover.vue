<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { coverColor } from './coverColor'

// 本の表紙（book.md 3.2・5.8）。自分で付けた画像（imageUrl）があれば画像、なければ題名入りの色カード。
// 画像を渡すのは、本棚の一覧と記録のモーダルだけ（N-25）。題名はとなりに文字で出すので、読み上げからは外す
const props = defineProps<{ title: string; size?: 'large'; imageUrl?: string | null }>()
const color = computed(() => coverColor(props.title))

// 画像が読めなければ色カードに戻す（期限付き URL は1時間で切れる）
const broken = ref(false)
watch(
  () => props.imageUrl,
  () => (broken.value = false),
)
const image = computed(() => (broken.value ? null : (props.imageUrl ?? null)))
</script>

<template>
  <span
    class="cover"
    :class="{ large: size === 'large', picture: image !== null }"
    :style="image === null ? { backgroundColor: color } : undefined"
    aria-hidden="true"
  >
    <img v-if="image !== null" :src="image" alt="" loading="lazy" @error="broken = true" />
    <span v-else class="name">{{ title }}</span>
  </span>
</template>

<style scoped>
.cover {
  display: block;
  flex: none;
  align-self: flex-start;
  width: 56px;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  padding: 5px 4px 5px 8px;
  border-radius: 2px 4px 4px 2px;
  /* 左の背の影で、本に見せる */
  background-image: linear-gradient(90deg, rgba(0, 0, 0, 0.22) 0 4px, transparent 4px);
  color: #fff;
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif;
  font-size: 0.6875rem;
  line-height: 1.35;
}
.cover.large {
  width: 112px;
  padding: 12px 8px 12px 16px;
  font-size: 0.9375rem;
}
/* 付けた画像は切り取らずに全部出し、余った所はうすい地にする */
.cover.picture {
  padding: 0;
  background: rgba(var(--v-border-color), 0.08);
}
.cover img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.name {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
}
</style>
