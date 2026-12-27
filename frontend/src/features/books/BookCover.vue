<script setup lang="ts">
import { computed } from 'vue'

import { coverColor } from './coverColor'

// 表紙の代わりの、題名入りの色カード（book.md 3.2）。
// 題名はとなりに文字で出すので、読み上げからは外す
const props = defineProps<{ title: string; size?: 'large' }>()
const color = computed(() => coverColor(props.title))
</script>

<template>
  <span
    class="cover"
    :class="{ large: size === 'large' }"
    :style="{ backgroundColor: color }"
    aria-hidden="true"
  >
    <span class="name">{{ title }}</span>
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
.name {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
}
</style>
