<script setup lang="ts">
import ArticleImage from './ArticleImage.vue'
import type { ArticleDetail } from './articlesApi'

// 記事の全文のいちばん上（見出し画像と題名）。見出し画像は、記事の中の画像の並びの1枚目
defineProps<{ article: ArticleDetail }>()
const emit = defineEmits<{ show: [index: number, event: Event] }>()
</script>

<template>
  <div>
    <ArticleImage
      v-if="article.headerImageUrl !== null"
      :url="article.headerImageUrl"
      :index="0"
      @show="(event) => emit('show', 0, event)"
    />
    <h2 class="title" data-test="article-title">{{ article.title }}</h2>
  </div>
</template>

<style scoped>
.title {
  margin: 8px 0 0;
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif;
  font-size: 1.375rem;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
</style>
