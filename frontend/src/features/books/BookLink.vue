<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import BookCover from './BookCover.vue'
import type { Book } from './booksApi'

// 投稿に付いた本（イベントでは課題本）のカード。押すと本のページへ
const props = defineProps<{ book: Book }>()

const route = useRoute()

// その本のページの中では今の URL のまま（「投稿」タブから「感想」へ戻さない）
const to = computed(() => {
  const { id } = props.book
  return route.name === 'book' && Number(route.params.id) === id ? route.fullPath : `/books/${id}`
})
</script>

<template>
  <RouterLink :to="to" class="book">
    <BookCover :title="book.title" />
    <span class="book-text">
      <span class="book-title">{{ book.title }}</span>
      <small v-if="book.authors" class="authors">{{ book.authors }}</small>
    </span>
  </RouterLink>
</template>

<style scoped>
.book {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  padding: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  color: inherit;
  text-decoration: none;
}
.book-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.book-title {
  font-weight: 700;
}
.authors {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
