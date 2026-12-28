<script setup lang="ts">
import PostCard from '@/features/posts/PostCard.vue'
import type { Post } from '@/features/posts/postsApi'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'

// 本のページの投稿の一覧の中身。「投稿」と「イベント」で同じ出し分けをする
defineProps<{
  status: 'idle' | 'loading' | 'ready' | 'failed'
  items: Post[]
  emptyText: string
  reloadTestId: string
  hasMore: boolean
  loadingMore: boolean
  moreFailed: boolean
}>()
const emit = defineEmits<{ reload: []; more: [] }>()
</script>

<template>
  <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-three-line" />
  <div v-else-if="status === 'failed'" class="text-center pa-4">
    <p role="alert" class="mb-2">読み込みに失敗しました</p>
    <v-btn variant="outlined" color="primary" :data-test="reloadTestId" @click="emit('reload')">
      もう一度読み込む
    </v-btn>
  </div>
  <p v-else-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-6">
    {{ emptyText }}
  </p>
  <template v-else>
    <PostCard v-for="item in items" :key="item.id" :post="item" />
  </template>
  <InfiniteScroll
    :has-more="hasMore"
    :loading="loadingMore"
    :failed="moreFailed"
    @load="emit('more')"
  />
</template>
