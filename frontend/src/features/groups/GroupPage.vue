<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch, type ComponentPublicInstance } from 'vue'

import { useFollowStore } from '@/features/follows/followStore'
import UserListItem from '@/features/follows/UserListItem.vue'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useCursorList, type CursorPage } from '@/shared/useCursorList'
import GroupLoadState from './GroupLoadState.vue'
import GroupMark from './GroupMark.vue'
import GroupPolicy from './GroupPolicy.vue'
import { fetchGroup, fetchGroupMembers, joinGroup, leaveGroup, type GroupMember } from './groupsApi'
import { canSeeMembers, doneMessage, groupAction, type GroupAction } from './groupStatus'
import { useRouteGroup } from './useRouteGroup'

// グループのページ（S-12）。中身が「メンバー」だけの間は、タブでなく見出しにする
type Sendable = Exclude<GroupAction, 'settings'>

const BUTTONS = {
  join: { label: '参加する', color: 'primary', variant: 'flat' },
  request: { label: '参加を申請する', color: 'primary', variant: 'flat' },
  withdraw: { label: '申請を取り下げる', color: 'primary', variant: 'outlined' },
  leave: { label: '退会する', color: 'error', variant: 'outlined' },
  settings: { label: '設定', color: 'primary', variant: 'outlined' },
} as const

const follows = useFollowStore()
const pageTitle = usePageTitleStore()
const snackbar = useSnackbarStore()

const {
  items: members,
  status: memberStatus,
  loadingMore,
  moreError,
  hasMore,
  load: loadMembers,
  loadMore,
  reset: resetMembers,
} = useCursorList<GroupMember>(fetchMembersPage)

const acting = ref(false) // 立場のボタンの返事を待っている
const confirmingLeave = ref(false)
let version = 0 // 押したことの返事で、グループが新しくなった回数

const { group, state, visit, reload, showNotFound } = useRouteGroup({
  routeName: 'group',
  clear() {
    resetMembers()
    acting.value = false
    confirmingLeave.value = false
  },
  loaded(found) {
    pageTitle.set(`/groups/${found.id}`, found.name)
    if (canSeeMembers(found)) void loadMembers()
  },
})

const action = computed(() => (group.value ? groupAction(group.value) : null))
const button = computed(() => (action.value ? BUTTONS[action.value] : null))
const locked = computed(() => group.value !== null && !canSeeMembers(group.value))
// 続きを「メンバーだけ」と断られた。下の InfiniteScroll の代わりに、もう一度読むボタンを出す
const refusedMore = computed(() => moreError.value?.code === 'GROUP_MEMBERS_ONLY')

async function fetchMembersPage(cursor: string | null): Promise<CursorPage<GroupMember>> {
  const asked = { visit: visit(), version }
  const mark = follows.mark()
  try {
    const page = await fetchGroupMembers(asked.visit.id, cursor)
    follows.learn(
      page.items.map((item) => item.user),
      mark,
    )
    return page
  } catch (failure) {
    if (toApiError(failure).code === 'GROUP_MEMBERS_ONLY') await recheck(asked)
    throw failure
  }
}

// 「メンバーだけ」と断られたら（外された・承認制に変わった）、グループを1回だけ読み直す。
// まだ見られると確かめられたときのほかは、メンバーの名前を画面に残さない
async function recheck(asked: { visit: ReturnType<typeof visit>; version: number }) {
  const stale = () => asked.visit !== visit() || asked.version !== version
  if (stale()) return
  try {
    const latest = await fetchGroup(asked.visit.id)
    if (stale()) return
    group.value = latest
    if (!canSeeMembers(latest)) resetMembers()
  } catch (failure) {
    if (stale()) return
    if (toApiError(failure).code === 'GROUP_NOT_FOUND') return showNotFound()
    resetMembers()
    memberStatus.value = 'failed'
  }
}

function onAction() {
  if (action.value === 'leave') confirmingLeave.value = true
  else if (action.value && action.value !== 'settings') void send(action.value)
}

async function send(kind: Sendable) {
  if (acting.value) return
  const asked = visit()
  acting.value = true
  try {
    const call = kind === 'join' || kind === 'request' ? joinGroup : leaveGroup
    const after = await call(asked.id)
    if (asked !== visit()) return
    version += 1
    group.value = after
    const message = doneMessage(kind, after)
    if (message) snackbar.show(message)
    if (canSeeMembers(after)) void loadMembers()
    else resetMembers()
  } catch (failure) {
    if (asked !== visit()) return
    const error = toApiError(failure)
    // 通信の失敗は、参加も退会も、もう一度押して害がないので、今の表示のままにする
    if (error.code === 'GROUP_NOT_FOUND') showNotFound()
    else snackbar.show((error.status ?? 0) >= 500 ? SAVE_FAILED_MESSAGE : error.message)
  }
  acting.value = false
  confirmingLeave.value = false
  await focusAction()
}

// 押したあと、フォーカスの行き先がなくなっていたら、新しいボタンへ移す（ほかの所にあれば動かさない）
const actionButton = useTemplateRef<ComponentPublicInstance>('actionButton')

async function focusAction() {
  await nextTick()
  const active = document.activeElement
  if (active === document.body || active?.closest('.leave-confirm')) {
    ;(actionButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
  }
}

// 確認を「キャンセル」や Esc で閉じたとき
watch(confirmingLeave, (open) => {
  if (!open && !acting.value) void focusAction()
})
</script>

<template>
  <GroupLoadState :state="state" @reload="reload">
    <template v-if="group">
      <section class="head">
        <div class="title">
          <GroupMark :name="group.name" :size="64" />
          <div class="heading">
            <h2 data-test="group-name">{{ group.name }}</h2>
            <GroupPolicy :policy="group.joinPolicy" data-test="group-policy" />
          </div>
        </div>
        <p v-if="group.description" class="description" data-test="group-description">
          {{ group.description }}
        </p>
        <div class="stats">
          <span data-test="group-count">メンバー {{ group.memberCount }}人</span>
          <span class="owner">
            管理者
            <RouterLink :to="`/users/${group.owner.username}`" data-test="group-owner">
              <UserAvatar :icon-url="group.owner.iconUrl" :size="24" />
              {{ group.owner.displayName }}
            </RouterLink>
          </span>
        </div>
        <div v-if="button" class="actions">
          <v-btn
            ref="actionButton"
            :color="button.color"
            :variant="button.variant"
            rounded="pill"
            :to="action === 'settings' ? `/groups/${group.id}/settings` : undefined"
            :loading="acting"
            :disabled="acting"
            data-test="group-action"
            @click="onAction"
          >
            {{ button.label }}
          </v-btn>
        </div>
      </section>

      <p v-if="locked" class="text-center text-medium-emphasis pa-8" data-test="members-locked">
        このグループの投稿はメンバーだけが見られます
      </p>
      <section v-else aria-labelledby="group-members">
        <h2 id="group-members" class="members-heading">メンバー</h2>
        <v-skeleton-loader
          v-if="memberStatus === 'loading'"
          type="list-item-avatar-two-line@3"
          aria-label="読み込み中"
        />
        <div v-else-if="memberStatus === 'failed'" class="text-center pa-6">
          <p role="alert" class="mb-2">読み込みに失敗しました</p>
          <v-btn variant="outlined" color="primary" data-test="reload-members" @click="loadMembers">
            もう一度読み込む
          </v-btn>
        </div>
        <template v-else>
          <ul class="members">
            <li v-for="item in members" :key="item.user.id" data-test="member">
              <p v-if="item.isOwner" class="owner-mark">
                <span data-test="member-owner">管理者</span>
              </p>
              <UserListItem :user="item.user" />
            </li>
          </ul>
          <div v-if="refusedMore" class="text-center pa-4">
            <p role="alert" class="mb-2">読み込みに失敗しました</p>
            <v-btn variant="outlined" color="primary" data-test="reload-members" @click="loadMore">
              もう一度読み込む
            </v-btn>
          </div>
          <InfiniteScroll
            v-else
            :has-more="hasMore"
            :loading="loadingMore"
            :failed="moreError !== null"
            @load="loadMore"
          />
        </template>
      </section>
    </template>
  </GroupLoadState>

  <ConfirmDialog
    v-model="confirmingLeave"
    class="leave-confirm"
    :message="`『${group?.name ?? ''}』を退会しますか？`"
    confirm-label="退会する"
    danger
    :loading="acting"
    @confirm="send('leave')"
  />
</template>

<style scoped>
.head {
  padding: 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  overflow-wrap: anywhere;
}
.title {
  display: flex;
  align-items: center;
  gap: 12px;
}
.heading {
  min-width: 0;
}
.heading h2 {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.4;
}
.description {
  margin: 12px 0 0;
  white-space: pre-wrap;
}
.stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 18px;
  margin-top: 8px;
  font-size: 0.875rem;
}
.owner {
  min-width: 0;
}
.owner a {
  text-decoration: none;
}
.owner a:hover {
  text-decoration: underline;
}
.actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}
.members-heading {
  margin: 0;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  font-size: 1rem;
}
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
