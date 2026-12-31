<script setup lang="ts">
import HashtagText from '@/features/hashtags/HashtagText.vue'
import { imageIndexOf } from './articleImages'
import ArticleImage from './ArticleImage.vue'
import type { ArticleDetail } from './articlesApi'

// 記事の本文のブロック（article.md 3.1・4.5）。v-html は使わない（N-27）。
// ハッシュタグをリンクにするのは、段落・引用・箇条書きだけ（4.6）。知らない種類は何も出さない
defineProps<{ article: ArticleDetail }>()
const emit = defineEmits<{ show: [index: number, event: Event] }>()
</script>

<template>
  <div class="article-body" data-test="article-body">
    <!-- pre-wrap の要素は空白もそのまま見えるので、中に改行や空白を足さない -->
    <template v-for="(block, index) in article.blocks" :key="index">
      <h3 v-if="block.type === 'heading'" data-test="block-heading">{{ block.text }}</h3>
      <p v-else-if="block.type === 'paragraph'" class="pre" data-test="block-paragraph">
        <HashtagText :text="block.text" />
      </p>
      <blockquote v-else-if="block.type === 'quote'" class="pre" data-test="block-quote">
        <HashtagText :text="block.text" />
      </blockquote>
      <ul v-else-if="block.type === 'list'" data-test="block-list">
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex">
          <HashtagText :text="item" />
        </li>
      </ul>
      <figure v-else-if="block.type === 'image'" data-test="block-image">
        <ArticleImage
          :url="block.imageUrl"
          :index="imageIndexOf(article, index)"
          @show="(event) => emit('show', imageIndexOf(article, index), event)"
        />
        <figcaption v-if="block.caption !== ''">{{ block.caption }}</figcaption>
      </figure>
    </template>
  </div>
</template>

<style scoped>
.article-body {
  margin-top: 8px;
  overflow-wrap: anywhere;
}
h3,
p,
blockquote,
ul,
figure {
  margin: 12px 0 0;
}
h3 {
  font-size: 1.125rem;
  line-height: 1.5;
}
.pre {
  white-space: pre-wrap;
}
blockquote {
  padding-left: 12px;
  border-left: 3px solid rgb(var(--v-theme-primary));
}
ul {
  padding-left: 1.3em;
  list-style: '・';
}
figcaption {
  margin-top: 4px;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
}
</style>
