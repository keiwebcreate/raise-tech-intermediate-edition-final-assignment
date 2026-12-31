<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'

import PostCard from '@/features/posts/PostCard.vue'
import { onPostEvent } from '@/features/posts/postEvents'
import { fetchHashtagPosts, type Post } from '@/features/posts/postsApi'
import { usePostReactions } from '@/features/posts/usePostReactions'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { useCursorList } from '@/shared/useCursorList'
import { hashtagNames, normalizeHashtagQuery } from './hashtagText'

// ハッシュタグの投稿一覧（S-10。hashtag.md 4.2）
const route = useRoute()
const reactions = usePostReactions()
const pageTitle = usePageTitleStore()

// URL の言葉をそろえたもの。ほかの画面へ移る途中は null
const word = computed(() =>
  route.name === 'hashtag' ? normalizeHashtagQuery(String(route.params.name)) : null,
)
let shown = ''

const { items, status, loadingMore, moreError, hasMore, load, loadMore } = useCursorList<Post>(
  async (cursor) => {
    // ハッシュタグになれない言葉の投稿はないので、呼ばない（「..」が URL の段として読まれないようにもする）
    if (hashtagNames(`#${shown}`)[0] !== shown) return { items: [], nextCursor: null }
    const mark = reactions.mark()
    const page = await fetchHashtagPosts(shown, cursor)
    reactions.learn(page.items, mark)
    return page
  },
)

watch(
  word,
  (next) => {
    if (next === null) return
    shown = next
    void load()
  },
  { immediate: true },
)
// 見出しは URL ごとに覚えるので、同じ言葉の別の書き方（SF と sf）へ移ったときも入れ直す
watch(
  () => (word.value === null ? null : route.path),
  (path) => {
    if (path !== null) pageTitle.set(path, `#${word.value}`)
  },
  { immediate: true },
)

// このハッシュタグの投稿だけを一覧に出す。外れた投稿は消す
onPostEvent((event) => {
  if (event.type === 'deleted') {
    items.value = items.value.filter((item) => item.id !== event.id)
    return
  }
  // 記事の知らせはカードの形で全文がなく、このハッシュタグが付いているかを決められないので、読み直す
  if (event.post.content === null) {
    void load()
    return
  }
  const about = hashtagNames(event.post.content).includes(shown)
  if (event.type === 'updated') {
    items.value = about
      ? items.value.map((item) => (item.id === event.post.id ? event.post : item))
      : items.value.filter((item) => item.id !== event.post.id)
    return
  }
  if (!about) return
  // 読み込み中・失敗のときは読み直す
  if (status.value !== 'ready') {
    void load()
    return
  }
  items.value = [event.post, ...items.value.filter((item) => item.id !== event.post.id)]
})
</script>

<template>
  <div>
    <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-three-line@3" />
    <div v-else-if="status === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">読み込みに失敗しました</p>
      <v-btn color="primary" data-test="reload" @click="load">もう一度読み込む</v-btn>
    </div>
    <p
      v-else-if="items.length === 0 && !hasMore"
      class="text-center text-medium-emphasis pa-8 none"
      role="status"
    >
      #{{ word }} の投稿はまだありません
    </p>
    <template v-else>
      <PostCard v-for="item in items" :key="item.id" :post="item" />
    </template>
    <InfiniteScroll
      :has-more="hasMore"
      :loading="loadingMore"
      :failed="moreError !== null"
      @load="loadMore"
    />
  </div>
</template>

<style scoped>
/* 長い言葉でも横にはみ出さない */
.none {
  overflow-wrap: anywhere;
}
</style>
