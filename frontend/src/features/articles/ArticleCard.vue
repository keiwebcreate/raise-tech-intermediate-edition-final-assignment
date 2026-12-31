<script setup lang="ts">
import { useBrokenImages } from '@/features/posts/useBrokenImages'
import type { ArticleCard } from './articlesApi'

// 一覧の記事のカード（article.md 4.5）。カードを押したときの移動は、外側の PostCard に任せる。
// 書き出しの #言葉はリンクにしない（4.6）
defineProps<{ postId: number; article: ArticleCard }>()

const { isBroken, markBroken } = useBrokenImages()
</script>

<template>
  <div class="article-card" data-test="article-card">
    <template v-if="article.headerImageUrl !== null">
      <p v-if="isBroken(article.headerImageUrl)" class="hero broken">画像を表示できません</p>
      <!-- 題名がすぐ下にあるので、飾りの画像 -->
      <img
        v-else
        class="hero"
        :src="article.headerImageUrl"
        alt=""
        @error="markBroken(article.headerImageUrl)"
      />
    </template>
    <div class="inner">
      <p class="kind">記事</p>
      <p class="title" data-test="article-title">{{ article.title }}</p>
      <p v-if="article.excerpt !== ''" class="excerpt" data-test="article-excerpt">
        {{ article.excerpt }}
      </p>
      <div class="foot">
        <span>約{{ article.readingMinutes }}分で読めます</span>
        <RouterLink
          :to="`/posts/${postId}`"
          class="read-more"
          :aria-label="`続きを読む：${article.title}`"
          data-test="read-more"
        >
          続きを読む
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.article-card {
  margin-top: 8px;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  overflow-wrap: anywhere;
}
.article-card p {
  margin: 0;
}
.hero {
  display: block;
  width: 100%;
  aspect-ratio: 2 / 1;
  object-fit: cover;
}
.article-card .broken {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  font-size: 0.8125rem;
}
.inner {
  padding: 10px 14px 12px;
}
.kind {
  color: rgb(var(--v-theme-primary));
  font-size: 0.75rem;
  font-weight: 700;
}
.article-card .title {
  display: -webkit-box;
  margin: 2px 0 4px;
  overflow: hidden;
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif;
  font-size: 1.1875rem;
  font-weight: 700;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
.excerpt {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.875rem;
}
.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 8px;
  margin-top: 6px;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
}
.read-more {
  display: inline-flex;
  align-items: center;
  min-height: 24px; /* 押せる広さ */
  margin-left: auto;
  color: rgb(var(--v-theme-primary));
}
</style>
