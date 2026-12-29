<script setup lang="ts">
import UserListItem from '@/features/follows/UserListItem.vue'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import LoadFailed from '@/shared/LoadFailed.vue'
import type { GroupMember } from './groupsApi'

// グループのページの「メンバー」タブの中身
defineProps<{
  status: 'idle' | 'loading' | 'ready' | 'failed'
  items: GroupMember[]
  hasMore: boolean
  loadingMore: boolean
  moreFailed: boolean
  // 続きを「メンバーだけ」と断られた。自動では続きを読まず、押したときだけ読み直す
  moreRefused: boolean
}>()
const emit = defineEmits<{ reload: []; more: [] }>()
</script>

<template>
  <v-skeleton-loader
    v-if="status === 'loading'"
    type="list-item-avatar-two-line@3"
    aria-label="読み込み中"
  />
  <LoadFailed v-else-if="status === 'failed'" test-id="reload-members" @reload="emit('reload')" />
  <template v-else>
    <ul class="members">
      <li v-for="item in items" :key="item.user.id" data-test="member">
        <p v-if="item.isOwner" class="owner-mark">
          <span data-test="member-owner">管理者</span>
        </p>
        <UserListItem :user="item.user" />
      </li>
    </ul>
    <LoadFailed v-if="moreRefused" test-id="reload-members" @reload="emit('more')" />
    <InfiniteScroll
      v-else
      :has-more="hasMore"
      :loading="loadingMore"
      :failed="moreFailed"
      @load="emit('more')"
    />
  </template>
</template>

<style scoped>
.members {
  margin: 0;
  padding: 0;
  list-style: none;
}
/* 印は人の行の上に置く（下に置くと、次の人のものに見える） */
.owner-mark {
  margin: 0;
  padding: 8px 16px 0;
}
.owner-mark span {
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(var(--v-theme-primary), 0.1);
  color: rgb(var(--v-theme-primary));
  font-size: 0.8125rem;
  font-weight: 700;
}
</style>
