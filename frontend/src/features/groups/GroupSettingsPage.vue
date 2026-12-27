<script setup lang="ts">
import { nextTick, ref, useTemplateRef } from 'vue'

import { useFollowStore } from '@/features/follows/followStore'
import UserListItem from '@/features/follows/UserListItem.vue'
import type { UserListItem as Person } from '@/features/users/usersApi'
import { toApiError } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useCursorList } from '@/shared/useCursorList'
import GroupLoadState from './GroupLoadState.vue'
import {
  approveRequest,
  fetchJoinRequests,
  rejectRequest,
  type GroupJoinRequest,
} from './groupsApi'
import { useRouteGroup } from './useRouteGroup'

// グループの設定（S-13）。今は「承認待ち」だけ
const follows = useFollowStore()
const snackbar = useSnackbarStore()

const { items, status, loadingMore, moreError, hasMore, load, loadMore, reset } =
  useCursorList<GroupJoinRequest>(async (cursor) => {
    const mark = follows.mark()
    const page = await fetchJoinRequests(visit().id, cursor)
    follows.learn(
      page.items.map((item) => item.user),
      mark,
    )
    return page
  })

const sending = ref(new Set<number>()) // 返事を待っている人の ID

const { state, visit, reload, showNotFound } = useRouteGroup({
  routeName: 'group-settings',
  clear() {
    reset()
    sending.value.clear()
  },
  // 管理者でなければ、申請は読まない（守るのはサーバーの 404。これは見た目だけ）
  loaded(found) {
    if (found.myStatus === 'owner') void load()
    else showNotFound()
  },
})

const heading = useTemplateRef<HTMLElement>('heading')

async function removeRow(userId: number) {
  items.value = items.value.filter((item) => item.user.id !== userId)
  if (items.value.length === 0 && hasMore.value) void loadMore()
  await nextTick()
  // 押したボタンが行と一緒に消えたときは、見出しへ移す（ほかの人のボタンにいれば動かさない）
  if (document.activeElement === document.body) heading.value?.focus()
}

async function respond(kind: 'approve' | 'reject', user: Person) {
  if (sending.value.has(user.id)) return
  const asked = visit()
  sending.value.add(user.id)
  try {
    const call = kind === 'approve' ? approveRequest : rejectRequest
    await call(asked.id, user.username)
    if (asked !== visit()) return
    snackbar.show(
      kind === 'approve'
        ? `${user.displayName}さんの参加を承認しました`
        : `${user.displayName}さんの申請をお断りしました`,
    )
    await removeRow(user.id)
  } catch (failure) {
    if (asked !== visit()) return
    const error = toApiError(failure)
    if (error.code === 'GROUP_NOT_FOUND') return showNotFound()
    if (error.code === 'JOIN_REQUEST_NOT_FOUND') {
      snackbar.show(error.message)
      await removeRow(user.id)
    } else {
      snackbar.show((error.status ?? 0) >= 500 ? SAVE_FAILED_MESSAGE : error.message)
    }
  }
  if (asked === visit()) sending.value.delete(user.id)
}
</script>

<template>
  <GroupLoadState :state="state" @reload="reload">
    <section aria-labelledby="group-requests">
      <h2
        id="group-requests"
        ref="heading"
        class="requests-heading"
        tabindex="-1"
        data-test="requests-heading"
      >
        承認待ち
      </h2>
      <v-skeleton-loader
        v-if="status === 'loading'"
        type="list-item-avatar-two-line@3"
        aria-label="読み込み中"
      />
      <div v-else-if="status === 'failed'" class="text-center pa-6">
        <p role="alert" class="mb-2">読み込みに失敗しました</p>
        <v-btn variant="outlined" color="primary" @click="load">もう一度読み込む</v-btn>
      </div>
      <template v-else-if="status === 'ready'">
        <p
          v-if="items.length === 0 && !hasMore"
          class="text-center text-medium-emphasis pa-8"
          role="status"
        >
          承認待ちの人はいません
        </p>
        <ul v-else class="requests">
          <li v-for="item in items" :key="item.user.id" data-test="request">
            <UserListItem :user="item.user">
              <template #actions>
                <div class="buttons">
                  <v-btn
                    color="primary"
                    size="small"
                    data-test="approve"
                    :aria-label="`承認する（@${item.user.username}）`"
                    :disabled="sending.has(item.user.id)"
                    @click="respond('approve', item.user)"
                  >
                    承認する
                  </v-btn>
                  <v-btn
                    variant="outlined"
                    color="primary"
                    size="small"
                    data-test="reject"
                    :aria-label="`お断りする（@${item.user.username}）`"
                    :disabled="sending.has(item.user.id)"
                    @click="respond('reject', item.user)"
                  >
                    お断りする
                  </v-btn>
                </div>
              </template>
            </UserListItem>
          </li>
        </ul>
        <InfiniteScroll
          :has-more="hasMore"
          :loading="loadingMore"
          :failed="moreError !== null"
          @load="loadMore"
        />
      </template>
    </section>
  </GroupLoadState>
</template>

<style scoped>
.requests-heading {
  margin: 0;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  font-size: 1rem;
}
.requests {
  margin: 0;
  padding: 0;
  list-style: none;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
