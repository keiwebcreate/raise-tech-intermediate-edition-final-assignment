<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useComposerStore } from '@/features/posts/composerStore'
import { onPostEvent } from '@/features/posts/postEvents'
import type { Post } from '@/features/posts/postsApi'
import type { ApiError } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useCursorList } from '@/shared/useCursorList'
import { fetchMyEvents, type MyEventsTab } from './eventsApi'
import MyEventCard from './MyEventCard.vue'
import { afterFailure } from './participationFailure'
import { useEventCopy } from './useEventCopy'

// 自分のイベント（S-15。event.md 4.10）
const TABS: { value: MyEventsTab; label: string; empty: string }[] = [
  { value: 'upcoming', label: '参加予定', empty: '参加予定のイベントはありません' },
  { value: 'hosting', label: '開いたイベント', empty: '開いたイベントはありません' },
  { value: 'past', label: '終わったイベント', empty: '終わったイベントはありません' },
]

const route = useRoute()
const router = useRouter()

// ほかの画面へ移る途中は、今のタブのままにする
const tab = computed<MyEventsTab>((previous) =>
  route.name !== 'events'
    ? (previous ?? 'upcoming')
    : (TABS.find((item) => item.value === route.query.tab)?.value ?? 'upcoming'),
)
const emptyText = computed(() => TABS.find((item) => item.value === tab.value)?.empty)

// タブの切り替えは履歴を増やさない
function setTab(value: unknown) {
  void router.replace({ path: '/events', query: { tab: value as MyEventsTab } })
}

// 読んでいる間にイベントが終わると並びが動くので、続きの重なりは投稿の id で除く
const { items, status, loadingMore, moreError, hasMore, load, loadMore } = useCursorList<Post>(
  (cursor) => fetchMyEvents(tab.value, cursor),
  (post) => post.id,
)

// 「複製」。M-01 を開いた投稿を覚えておき、閉じたあとのフォーカスに使う
let copiedId: number | null = null
const {
  copyingId,
  copy,
  cancel: cancelCopy,
} = useEventCopy({
  onOpen: (postId) => {
    copiedId = postId
  },
})

watch(
  tab,
  () => {
    cancelCopy() // ほかのタブを見ているときに、急に開かない
    void load()
  },
  { immediate: true },
)

const panel = useTemplateRef<HTMLElement>('panel')

// 押したボタンが画面から消えてフォーカスが行き先を失ったら、タブの中身へ移す。
// ほかの所へ移っていたら、動かさない
async function keepFocus() {
  await nextTick()
  if (document.activeElement === document.body) panel.value?.focus({ preventScroll: true })
}

// 「複製」から開いた M-01 が閉じたら、押したボタンへ戻す。一覧を読み直していてボタンがなければ、
// タブの中身へ。ほかの所へ移っていたら、動かさない
const composer = useComposerStore()
watch(
  () => composer.target,
  async (target) => {
    if (target !== null || copiedId === null) return
    const id = copiedId
    copiedId = null
    await nextTick()
    const active = document.activeElement
    if (active !== document.body && !active?.closest('.v-overlay')) return
    const button = panel.value?.querySelector<HTMLElement>(`#copy-event-${id}`)
    ;(button ?? panel.value)?.focus({ preventScroll: true })
  },
)

function remove(id: number) {
  items.value = items.value.filter((item) => item.id !== id)
  void keepFocus()
}

function cancelFailed(id: number, error: ApiError) {
  const next = afterFailure(error)
  if (next === 'remove') remove(id)
  if (next === 'reload') {
    // 読み直しが終わるのは待たない（一覧は、読み直しを始めたところで消える）
    void load()
    void keepFocus()
  }
}

onPostEvent((event) => {
  if (event.type === 'deleted') {
    remove(event.id) // 「複製」を押して、もう消えていたときも通る
  } else if (event.type === 'updated') {
    // 順番が変わるはずでも、その場で差し替える（開き直すと正しい順になる）
    items.value = items.value.map((item) => (item.id === event.post.id ? event.post : item))
  } else if (tab.value === 'hosting' && event.post.event) {
    void load()
  }
})
</script>

<template>
  <div>
    <v-tabs class="tabs" :model-value="tab" color="primary" grow @update:model-value="setTab">
      <v-tab
        v-for="item in TABS"
        :id="`events-tab-${item.value}`"
        :key="item.value"
        :value="item.value"
        aria-controls="events-tabpanel"
      >
        {{ item.label }}
      </v-tab>
    </v-tabs>

    <!-- 中身は、選んだタブの1つだけを出す（id は同じ） -->
    <section
      id="events-tabpanel"
      ref="panel"
      role="tabpanel"
      tabindex="-1"
      :aria-labelledby="`events-tab-${tab}`"
    >
      <v-skeleton-loader
        v-if="status === 'loading'"
        type="list-item-three-line@3"
        aria-label="読み込み中"
      />
      <div v-else-if="status === 'failed'" class="text-center pa-8">
        <p role="alert" class="mb-4">読み込みに失敗しました</p>
        <v-btn color="primary" data-test="reload-events" @click="load">もう一度読み込む</v-btn>
      </div>
      <template v-else-if="status === 'ready'">
        <p v-if="items.length === 0 && !hasMore" class="text-center text-medium-emphasis pa-8">
          {{ emptyText }}
        </p>
        <ul v-else class="events">
          <li v-for="item in items" :key="item.id">
            <MyEventCard
              :post="item"
              :cancelable="tab === 'upcoming'"
              :copying="copyingId === item.id"
              @canceled="remove(item.id)"
              @failed="(error) => cancelFailed(item.id, error)"
              @copy="copy(item.id)"
            />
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
  </div>
</template>

<style scoped>
/* 3つの見出しは、初めの余白・字間・文字の大きさだと 320px に収まらず、右が隠れる */
@media (max-width: 400px) {
  .tabs .v-tab {
    min-width: 0;
    padding: 0 4px;
    font-size: 0.875rem;
    letter-spacing: normal;
  }
}
.events {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
