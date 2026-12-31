<script setup lang="ts">
import { computed } from 'vue'

import type { AttachedBook } from '@/features/books/booksApi'
import { coverColor } from '@/features/books/coverColor'
import ImageViewer from '@/features/posts/ImageViewer.vue'
import { useImageViewer } from '@/features/posts/useImageViewer'
import ArticleBody from './ArticleBody.vue'
import ArticleHeading from './ArticleHeading.vue'
import { articleImages } from './articleImages'
import type { ArticleDetail } from './articlesApi'

// 公開したときの見た目（article.md 4.1 の 7）。投稿の詳細と同じ部品で出す。本はリンクにしない
const props = defineProps<{ article: ArticleDetail; book: AttachedBook | null }>()

const media = computed(() => articleImages(props.article))
const { shown, show, close } = useImageViewer()
</script>

<template>
  <div class="preview">
    <ArticleHeading :article="article" @show="show" />
    <ArticleBody :article="article" @show="show" />
    <div v-if="book" class="book">
      <!-- 題名は1回だけ出すので、色だけのカードにする -->
      <span class="cover" :style="{ backgroundColor: coverColor(book.title) }" aria-hidden="true" />
      <span class="book-title">{{ book.title }}</span>
    </div>
    <ImageViewer :media="media" :index="shown" @move="shown = $event" @close="close" />
  </div>
</template>

<style scoped>
.preview {
  padding: 16px;
}
.book {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  padding: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}
.cover {
  flex: none;
  width: 56px;
  aspect-ratio: 2 / 3;
  border-radius: 2px 4px 4px 2px;
  background-image: linear-gradient(90deg, rgba(0, 0, 0, 0.22) 0 4px, transparent 4px);
}
.book-title {
  min-width: 0;
  font-weight: 700;
  overflow-wrap: anywhere;
}
</style>
