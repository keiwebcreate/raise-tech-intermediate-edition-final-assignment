<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue'

import UserListItem from '@/features/follows/UserListItem.vue'
import type { UserListItem as Person } from '@/features/users/usersApi'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import LoadFailed from '@/shared/LoadFailed.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useCursorList } from '@/shared/useCursorList'
import { fetchGroupMembers, removeGroupMember, type GroupMember } from './groupsApi'
import { actionFailureMessage } from './useRouteGroup'

// グループの設定の「メンバー」：外す。visit と showNotFound は useRouteGroup のもの
const props = defineProps<{
  active: boolean // このタブを開いている
  visit: () => { id: number }
  showNotFound: () => void
}>()

const snackbar = useSnackbarStore()

const { items, status, error, loadingMore, moreError, hasMore, load, loadMore, reset } =
  useCursorList<GroupMember>((cursor) => fetchGroupMembers(props.visit().id, cursor))

// 開くたびにはじめから読む。離れたら空にして、前に読んでいた分の返事は使わない
watch(
  () => props.active,
  (active) => (active ? void load() : reset()),
  { immediate: true },
)

// 読んでいる間にグループが消えた（はじめの読み込みでも続きでも）
watch([error, moreError], (failures) => {
  if (failures.some((failure) => failure?.code === 'GROUP_NOT_FOUND')) props.showNotFound()
})

const content = useTemplateRef<HTMLElement>('content')

// 確認の相手。閉じる途中で文が変わらないように、閉じても残す
const target = ref<Person | null>(null)
const confirming = ref(false)
const sending = ref(false) // 返事を待っている（確認は開いたまま）

function ask(user: Person) {
  if (sending.value) return
  target.value = user
  confirming.value = true
}

// 確認を閉じたあと、フォーカスの行き先がなくなっていたら戻す（ほかの所にあれば動かさない）。
// 行が残っていればその「外す」、消えていたらタブの中身へ
async function closeConfirm(user: Person) {
  confirming.value = false
  await nextTick()
  const active = document.activeElement
  if (!props.active) return
  if (active !== document.body && !active?.closest('.remove-confirm')) return
  const button = content.value?.querySelector<HTMLElement>(`[data-user="${user.id}"]`)
  ;(button ?? content.value)?.focus({ preventScroll: true })
}

async function removeRow(userId: number) {
  // 開き直して読んでいる途中なら、消える前の一覧が届くかもしれないので、読み直す
  if (status.value === 'loading') return void load()
  items.value = items.value.filter((item) => item.user.id !== userId)
  if (items.value.length === 0 && hasMore.value) void loadMore()
}

async function remove() {
  const user = target.value
  // 閉じていく途中の確認の「外す」では送らない
  if (!user || !confirming.value || sending.value) return
  const asked = props.visit()
  sending.value = true
  try {
    await removeGroupMember(asked.id, user.username)
    if (asked !== props.visit()) return
    snackbar.show(`${user.displayName}さんをグループから外しました`)
    await removeRow(user.id)
  } catch (failure) {
    if (asked !== props.visit()) return
    const reason = toApiError(failure)
    if (reason.code === 'GROUP_NOT_FOUND') return props.showNotFound()
    // サーバーの文は、アカウントが消えたように読めるので使わない
    if (reason.code === 'USER_NOT_FOUND') {
      snackbar.show(`${user.displayName}さんは、もうメンバーではありません`)
      await removeRow(user.id)
    } else {
      snackbar.show(actionFailureMessage(reason))
    }
  }
  sending.value = false
  await closeConfirm(user)
}
</script>

<template>
  <!-- 押した行が消えたときのフォーカスの行き先なので、読み込み中なども残す -->
  <div ref="content" class="content" tabindex="-1">
    <v-skeleton-loader
      v-if="status === 'loading'"
      type="list-item-avatar-two-line@3"
      aria-label="読み込み中"
    />
    <LoadFailed v-else-if="status === 'failed'" test-id="reload-members" @reload="load" />
    <template v-else-if="status === 'ready'">
      <ul class="members">
        <li v-for="item in items" :key="item.user.id">
          <UserListItem :user="item.user">
            <!-- 何も出さないと、部品の側がフォローのボタンを出すので、どちらかを必ず出す -->
            <template #actions>
              <span v-if="item.isOwner" class="owner-mark">管理者</span>
              <v-btn
                v-else
                variant="outlined"
                color="error"
                size="small"
                data-test="remove-member"
                :data-user="item.user.id"
                :aria-label="`外す（@${item.user.username}）`"
                @click="ask(item.user)"
              >
                外す
              </v-btn>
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
  </div>

  <ConfirmDialog
    :model-value="confirming"
    class="remove-confirm"
    :message="`${target?.displayName}さんをグループから外しますか？`"
    confirm-label="外す"
    danger
    :loading="sending"
    @update:model-value="target && closeConfirm(target)"
    @confirm="remove"
  />
</template>

<style scoped>
.members {
  margin: 0;
  padding: 0;
  list-style: none;
}
.owner-mark {
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(var(--v-theme-primary), 0.1);
  color: rgb(var(--v-theme-primary));
  font-size: 0.8125rem;
  font-weight: 700;
}
</style>
