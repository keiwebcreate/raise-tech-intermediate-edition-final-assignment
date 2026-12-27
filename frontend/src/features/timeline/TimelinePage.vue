<script setup lang="ts">
import PostCard from '@/features/posts/PostCard.vue'
import { onPostEvent } from '@/features/posts/postEvents'
import PostForm from '@/features/posts/PostForm.vue'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useCursorList } from '@/shared/useCursorList'
import { fetchTimeline, type TimelineItem } from './timelineApi'
import { useNewPostCount } from './useNewPostCount'

// タイムライン（S-03）。今は「すべて」だけなので、タブは出さない（screen-design.md 3.1）
const { isDesktop } = useScreenWidth()

const { items, status, loadingMore, moreError, hasMore, headCursor, load, loadMore } =
  useCursorList<TimelineItem>(fetchTimeline)
const { count } = useNewPostCount(
  () => status.value === 'ready',
  () => headCursor.value,
)

void load()

// 作った投稿は一番上へ。headCursor は動かさない（間に入った他人の投稿を数え落とさないように）
onPostEvent((event) => {
  if (event.type === 'deleted') {
    items.value = items.value.filter((item) => item.post.id !== event.id)
    return
  }
  if (event.type === 'updated') {
    items.value = items.value.map((item) =>
      item.post.id === event.post.id ? { ...item, post: event.post } : item,
    )
    return
  }
  if (status.value !== 'ready') {
    void load()
    return
  }
  items.value = [
    { kind: 'post', post: event.post },
    ...items.value.filter((item) => item.post.id !== event.post.id),
  ]
})

// 読んでいる途中で一覧がずれないように、押したときだけ読み直す
function showNew() {
  window.scrollTo({ top: 0 })
  void load()
}
</script>

<template>
  <div>
    <div v-if="isDesktop" class="composer">
      <PostForm />
    </div>

    <div v-if="count > 0" class="new">
      <v-btn variant="tonal" color="primary" block data-test="new-posts" @click="showNew">
        新しい投稿 {{ count >= 100 ? '100件以上' : `${count}件` }}
      </v-btn>
    </div>

    <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-three-line@3" />
    <div v-else-if="status === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">読み込みに失敗しました</p>
      <v-btn color="primary" data-test="reload" @click="load">もう一度読み込む</v-btn>
    </div>
    <p v-else-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-8">
      まだ投稿がありません
    </p>
    <template v-else>
      <PostCard v-for="item in items" :key="item.post.id" :post="item.post" />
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
.composer {
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.new {
  padding: 8px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
