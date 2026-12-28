<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useCursorList } from '@/shared/useCursorList'
import NotificationCard from './NotificationCard.vue'
import {
  fetchNotifications,
  markNotificationsRead,
  type NotificationItem,
} from './notificationsApi'
import { countLabel } from './notificationView'
import { useUnreadStore } from './unreadStore'

// 通知の一覧（S-14。notification.md 4.2・4.3）
const unreadStore = useUnreadStore()
const { items, status, error, loadingMore, moreError, hasMore, load, loadMore } =
  useCursorList<NotificationItem>(fetchNotifications)

const readAt = ref<string | null>(null) // この画面で既読にした日時
const marked = ref(false) // 既読ができた（0件なら、送らずにできたことにする）
let round = 0 // 読み直すたびに増やし、前の読み込みの既読の返事は使わない

// 1ページ目が読めたら、そこまでを既読にする
async function markRead() {
  const current = round
  const top = items.value[0]
  try {
    const at = top ? await markNotificationsRead(top.id) : null
    if (current === round) {
      readAt.value = at
      marked.value = true
    }
    // ベルの数は、この画面を離れたあとに返事が届いても消す。消してから聞き直す
    unreadStore.clear()
    void unreadStore.refresh()
  } catch {
    // 何も出さない。数と色はそのままで、次に開いたときにまた送る
  }
}

// load() を待たずに、読めたことを見て送る（続けて読み直したとき、古い読み込みのあとに送らないように）
watch(status, (value) => {
  if (value === 'ready') void markRead()
})

// 最初から読み直す
function reload() {
  round += 1
  readAt.value = null
  marked.value = false
  void load()
}

void load()

// 開いている間に届いた分。読んでいる途中で一覧がずれないように、押したときだけ読み直す
const hasNew = computed(() => status.value === 'ready' && marked.value && unreadStore.count > 0)

function showNew() {
  window.scrollTo({ top: 0 })
  reload()
}

// 開いたときに未読だったもの。既読の返事が来ても、色は消えない
const isUnread = (item: NotificationItem) => item.readAt === null || item.readAt === readAt.value

// 別の人に切り替わって断られたときだけ、サーバーの文言を出す
const failure = computed(() =>
  error.value?.code === 'USER_CHANGED' ? error.value.message : '読み込みに失敗しました',
)
</script>

<template>
  <div>
    <div v-if="hasNew" class="new">
      <v-btn variant="tonal" color="primary" block data-test="new-notifications" @click="showNew">
        新しい通知 {{ countLabel(unreadStore.count) }}
      </v-btn>
    </div>

    <v-skeleton-loader
      v-if="status === 'loading'"
      type="list-item-avatar-three-line@3"
      aria-label="読み込み中"
    />
    <div v-else-if="status === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">{{ failure }}</p>
      <v-btn color="primary" data-test="reload-notifications" @click="reload">
        もう一度読み込む
      </v-btn>
    </div>
    <template v-else-if="status === 'ready'">
      <p v-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-8">
        まだ通知はありません
      </p>
      <ul v-else class="notifications">
        <li v-for="item in items" :key="item.id">
          <NotificationCard :item="item" :unread="isUnread(item)" />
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
</template>

<style scoped>
.new {
  padding: 8px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.notifications {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
