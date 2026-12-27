<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { UserListItem as ListUser } from '@/features/users/usersApi'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { useCursorList } from '@/shared/useCursorList'
import { fetchFollowList, type FollowListName } from './followApi'
import { useFollowStore } from './followStore'
import UserListItem from './UserListItem.vue'

// フォロー・フォロワーの一覧（S-07）
const route = useRoute()
const router = useRouter()
const pageTitle = usePageTitleStore()
const follows = useFollowStore()

const EMPTY: Record<FollowListName, string> = {
  following: 'まだ誰もフォローしていません',
  followers: 'まだフォロワーはいません',
}

// ほかの画面へ移る途中は null
const username = computed(() =>
  route.name === 'follow-list' ? String(route.params.username) : null,
)
const list = computed<FollowListName>(() =>
  route.params.list === 'followers' ? 'followers' : 'following',
)

let shownName = ''
let shownList: FollowListName = 'following'

const { items, status, error, loadingMore, moreError, hasMore, load, loadMore } =
  useCursorList<ListUser>(async (cursor) => {
    const mark = follows.mark()
    const page = await fetchFollowList(shownName, shownList, cursor)
    follows.learn(page.items, mark)
    return page
  })

const notFound = computed(() => error.value?.code === 'USER_NOT_FOUND')

watch(
  [username, list],
  ([name, nextList]) => {
    if (name === null) return
    shownName = name
    shownList = nextList
    pageTitle.set(route.path, `@${name.toLowerCase()}`)
    void load()
  },
  { immediate: true },
)

// タブの切り替えは履歴を増やさない（「←」1回でプロフィールへ戻る）
function setList(value: unknown) {
  if (username.value === null) return
  void router.replace(`/users/${username.value}/${String(value)}`)
}
</script>

<template>
  <div>
    <p v-if="status === 'failed' && notFound" class="text-center pa-8">
      このアカウントは存在しません
    </p>
    <template v-else>
      <v-tabs :model-value="list" color="primary" grow @update:model-value="setList">
        <v-tab id="follow-tab-following" value="following" aria-controls="follow-tabpanel">
          フォロー中
        </v-tab>
        <v-tab id="follow-tab-followers" value="followers" aria-controls="follow-tabpanel">
          フォロワー
        </v-tab>
      </v-tabs>

      <section id="follow-tabpanel" role="tabpanel" :aria-labelledby="`follow-tab-${list}`">
        <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-two-line@3" />
        <div v-else-if="status === 'failed'" class="text-center pa-8">
          <p role="alert" class="mb-4">読み込みに失敗しました</p>
          <v-btn color="primary" data-test="reload" @click="load">もう一度読み込む</v-btn>
        </div>
        <p v-else-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-8">
          {{ EMPTY[list] }}
        </p>
        <!-- 解除しても行は消さない（押し間違えても、その場でやり直せる） -->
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
      </section>
    </template>
  </div>
</template>

<style scoped>
.users {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
