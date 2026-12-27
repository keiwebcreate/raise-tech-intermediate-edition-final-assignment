<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { watch } from 'vue'

import type { UserListItem as ListUser } from '@/features/users/usersApi'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useCursorList, type CursorPage } from '@/shared/useCursorList'
import { useFollowStore } from './followStore'
import UserListItem from './UserListItem.vue'

// 人の一覧のモーダル（M-02）。何の一覧かは、題と読み方で渡す。スマホは全画面
const props = defineProps<{
  title: string
  empty: string // 0人のときの文言
  fetchPage: (cursor: string | null) => Promise<CursorPage<ListUser>>
}>()
const open = defineModel<boolean>({ required: true })

const follows = useFollowStore()
const { isMobile } = useScreenWidth()

const { items, status, error, loadingMore, moreError, hasMore, load, loadMore, reset } =
  useCursorList<ListUser>(async (cursor) => {
    const mark = follows.mark()
    const page = await props.fetchPage(cursor)
    follows.learn(page.items, mark)
    return page
  })

// 開くたびに読み直す。閉じたら、あとから届いた返事は使わない
watch(open, (value) => {
  if (value) void load()
  else reset()
})

// 名前・アイコンを押したら、閉じてから移る。今いる画面と同じ行き先だと URL が変わらないので、
// 画面が替わったことではなく、リンクが押されたことで閉じる
function closeOnLink(event: MouseEvent) {
  if (event.ctrlKey || event.metaKey || event.shiftKey) return // 別のタブで開くときは残す
  if ((event.target as HTMLElement).closest('a')) open.value = false
}
</script>

<template>
  <v-dialog v-model="open" :fullscreen="isMobile" max-width="500" scrollable :aria-label="title">
    <v-card v-if="open">
      <div class="head">
        <h2 class="heading">{{ title }}</h2>
        <v-btn
          :icon="mdiClose"
          variant="text"
          aria-label="閉じる"
          data-test="close-users"
          @click="open = false"
        />
      </div>
      <v-card-text class="pa-0" @click="closeOnLink">
        <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-two-line@3" />
        <div v-else-if="status === 'failed'" class="text-center pa-8">
          <!-- 見つからない（消された投稿など）は、読み直しても同じなので、ボタンを出さない -->
          <p v-if="error?.status === 404" role="alert">{{ error.message }}</p>
          <template v-else>
            <p role="alert" class="mb-4">読み込みに失敗しました</p>
            <v-btn color="primary" data-test="reload-users" @click="load">もう一度読み込む</v-btn>
          </template>
        </div>
        <p v-else-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-8">
          {{ empty }}
        </p>
        <ul v-else class="users">
          <li v-for="item in items" :key="item.id" data-test="user">
            <UserListItem :user="item" />
          </li>
        </ul>
        <InfiniteScroll
          :has-more="hasMore"
          :loading="loadingMore"
          :failed="moreError !== null"
          @load="loadMore"
        />
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 0 16px;
}
.heading {
  margin: 0;
  font-size: 1rem;
}
.users {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
