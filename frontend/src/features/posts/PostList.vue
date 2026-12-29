<script setup lang="ts">
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import LoadFailed from '@/shared/LoadFailed.vue'
import PostCard from './PostCard.vue'
import type { Post } from './postsApi'

// 投稿の一覧の中身（本のページとグループのページで共用）。「投稿」と「イベント」で同じ出し分けをする
defineProps<{
  status: 'idle' | 'loading' | 'ready' | 'failed'
  items: Post[]
  emptyText: string
  reloadTestId: string
  hasMore: boolean
  loadingMore: boolean
  moreFailed: boolean
  // 続きを「メンバーだけ」と断られた。自動では続きを読まず、押したときだけ読み直す
  moreRefused?: boolean
  hideGroup?: boolean // 各投稿の「グループ名」を出さない
}>()
const emit = defineEmits<{ reload: []; more: [] }>()
</script>

<template>
  <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-three-line" />
  <LoadFailed v-else-if="status === 'failed'" :test-id="reloadTestId" @reload="emit('reload')" />
  <p v-else-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-6">
    {{ emptyText }}
  </p>
  <template v-else>
    <PostCard v-for="item in items" :key="item.id" :post="item" :hide-group="hideGroup" />
  </template>
  <LoadFailed v-if="moreRefused" :test-id="reloadTestId" @reload="emit('more')" />
  <InfiniteScroll
    v-else
    :has-more="hasMore"
    :loading="loadingMore"
    :failed="moreFailed"
    @load="emit('more')"
  />
</template>
