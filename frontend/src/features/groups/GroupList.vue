<script setup lang="ts">
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import GroupCard from './GroupCard.vue'
import type { Group } from './groupsApi'

// 一覧の中身。「参加中」と「探す」で同じ出し分けをする。空のときの中身は、呼ぶ側が slot で出す
defineProps<{
  status: 'idle' | 'loading' | 'ready' | 'failed'
  items: Group[]
  failure?: string // 失敗のときの文言（サーバーが言葉の誤りを返したとき）
  hasMore: boolean
  loadingMore: boolean
  moreFailed: boolean
}>()
const emit = defineEmits<{ reload: []; more: [] }>()
</script>

<template>
  <v-skeleton-loader
    v-if="status === 'loading'"
    type="list-item-avatar-three-line@3"
    aria-label="読み込み中"
  />
  <div v-else-if="status === 'failed'" class="text-center pa-8">
    <p role="alert" class="mb-4">{{ failure ?? '読み込みに失敗しました' }}</p>
    <v-btn color="primary" data-test="reload-groups" @click="emit('reload')">
      もう一度読み込む
    </v-btn>
  </div>
  <template v-else-if="status === 'ready'">
    <div v-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-8">
      <slot name="empty" />
    </div>
    <ul v-else class="groups">
      <li v-for="item in items" :key="item.id">
        <GroupCard :group="item" />
      </li>
    </ul>
    <InfiniteScroll
      :has-more="hasMore"
      :loading="loadingMore"
      :failed="moreFailed"
      @load="emit('more')"
    />
  </template>
</template>

<style scoped>
.groups {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
