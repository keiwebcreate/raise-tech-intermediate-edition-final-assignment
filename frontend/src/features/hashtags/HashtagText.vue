<script setup lang="ts">
import { computed } from 'vue'

import { splitHashtags } from './hashtagText'

// 本文を出し、ハッシュタグは一覧（S-10）へのリンクにする（hashtag.md 4.1）。v-html は使わない（N-27）。
// 外側の要素は持たないので、本文の要素の中に置く
const props = defineProps<{ text: string }>()

const parts = computed(() => splitHashtags(props.text))
</script>

<template>
  <!-- 本文は空白もそのまま見えるので、文字の前後に改行や空白を入れない -->
  <template v-for="(part, index) in parts" :key="index">
    <RouterLink
      v-if="part.hashtag !== null"
      class="hashtag"
      :to="{ name: 'hashtag', params: { name: part.hashtag } }"
      >{{ part.text }}</RouterLink
    >
    <template v-else>{{ part.text }}</template>
  </template>
</template>

<style scoped>
/* 本文の黒との差が色だけでは足りないので、下線を付ける */
.hashtag {
  color: rgb(var(--v-theme-primary));
  text-decoration: underline;
}
</style>
