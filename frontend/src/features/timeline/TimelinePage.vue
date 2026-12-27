<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { usePostLikeStore } from '@/features/likes/postLikeStore'
import PostCard from '@/features/posts/PostCard.vue'
import { onPostEvent } from '@/features/posts/postEvents'
import PostForm from '@/features/posts/PostForm.vue'
import { fetchProfile } from '@/features/users/usersApi'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useCursorList } from '@/shared/useCursorList'
import { readLastTab, saveLastTab } from './lastTab'
import { fetchTimeline, type TimelineItem, type TimelineTab } from './timelineApi'
import { useNewPostCount } from './useNewPostCount'

// タイムライン（S-03）。「グループ」のタブは、グループの機能で足す
const { isDesktop } = useScreenWidth()
const userId = useAuthStore().user?.id ?? 0

const tab = ref<TimelineTab>(readLastTab(userId))
const likes = usePostLikeStore()

const { items, status, loadingMore, moreError, hasMore, headCursor, load, loadMore } =
  useCursorList<TimelineItem>(async (cursor) => {
    const mark = likes.mark()
    const page = await fetchTimeline(tab.value, cursor)
    likes.learn(
      page.items.map((item) => item.post),
      mark,
    )
    return page
  })
const { count } = useNewPostCount(
  () => tab.value,
  () => status.value === 'ready',
  () => headCursor.value,
)

void load()

// 同じタブを押し直しても読み直す（ほかの人の編集・削除は、ここで反映する）
function select(next: TimelineTab) {
  tab.value = next
  saveLastTab(userId, next)
  void load()
}

// 「フォロー中」が空のときは、誰もフォローしていないかどうかで文言を分ける。
// 数が分かるまでは何も出さない
const NO_POSTS = 'まだ投稿がありません'
const NOBODY_FOLLOWED =
  'まだ誰もフォローしていません。『すべて』や検索から、気になる人を探してみましょう'
const empty = computed(() => status.value === 'ready' && items.value.length === 0 && !hasMore.value)
const followingEmpty = ref<string | null>(null)
const emptyMessage = computed(() => (tab.value === 'all' ? NO_POSTS : followingEmpty.value))

let asked = 0
watch(
  () => empty.value && tab.value === 'following',
  async (needed) => {
    asked += 1
    const current = asked
    followingEmpty.value = null
    if (!needed) return
    let message = NO_POSTS
    try {
      if ((await fetchProfile('me')).followingCount === 0) message = NOBODY_FOLLOWED
    } catch {
      // 数が読めなければ「まだ投稿がありません」
    }
    if (current === asked) followingEmpty.value = message
  },
  { flush: 'sync' },
)

// 作った投稿は一番上へ。headCursor は動かさない（間に入った他人の投稿を数え落とさないように）
onPostEvent((event) => {
  if (event.type === 'deleted') {
    items.value = items.value.filter((item) => item.post.id !== event.id)
    return
  }
  if (event.type === 'updated') {
    items.value = items.value.map((item) =>
      item.post.id === event.post.id ? { ...item, post: event.post } : item,
    )
    return
  }
  if (status.value !== 'ready') {
    void load()
    return
  }
  items.value = [
    { kind: 'post', post: event.post },
    ...items.value.filter((item) => item.post.id !== event.post.id),
  ]
})

// 読んでいる途中で一覧がずれないように、押したときだけ読み直す
function showNew() {
  window.scrollTo({ top: 0 })
  void load()
}
</script>

<template>
  <div>
    <!-- 同じタブを押し直したときは update:model-value が来ないので、click で受ける -->
    <v-tabs :model-value="tab" color="primary" grow>
      <v-tab
        id="timeline-tab-all"
        value="all"
        aria-controls="timeline-tabpanel"
        @click="select('all')"
      >
        すべて
      </v-tab>
      <v-tab
        id="timeline-tab-following"
        value="following"
        aria-controls="timeline-tabpanel"
        @click="select('following')"
      >
        フォロー中
      </v-tab>
    </v-tabs>

    <div v-if="isDesktop" class="composer">
      <PostForm />
    </div>

    <section id="timeline-tabpanel" role="tabpanel" :aria-labelledby="`timeline-tab-${tab}`">
      <div v-if="count > 0" class="new">
        <v-btn variant="tonal" color="primary" block data-test="new-posts" @click="showNew">
          新しい投稿 {{ count >= 100 ? '100件以上' : `${count}件` }}
        </v-btn>
      </div>

      <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-three-line@3" />
      <div v-else-if="status === 'failed'" class="text-center pa-8">
        <p role="alert" class="mb-4">読み込みに失敗しました</p>
        <v-btn color="primary" data-test="reload" @click="load">もう一度読み込む</v-btn>
      </div>
      <template v-else-if="empty">
        <div v-if="emptyMessage" class="text-center pa-8">
          <p class="text-medium-emphasis" data-test="empty">{{ emptyMessage }}</p>
          <v-btn
            v-if="emptyMessage === NOBODY_FOLLOWED"
            class="mt-4"
            color="primary"
            to="/search?tab=users"
            data-test="find-users"
          >
            ユーザーを検索
          </v-btn>
        </div>
      </template>
      <template v-else>
        <PostCard v-for="item in items" :key="item.post.id" :post="item.post" />
      </template>

      <InfiniteScroll
        :has-more="hasMore"
        :loading="loadingMore"
        :failed="moreError !== null"
        @load="loadMore"
      />
    </section>
  </div>
</template>

<style scoped>
.composer {
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.new {
  padding: 8px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
