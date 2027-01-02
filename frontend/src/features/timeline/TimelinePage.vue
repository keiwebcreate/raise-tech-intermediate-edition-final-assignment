<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { fetchPostableGroups } from '@/features/groups/groupsApi'
import PostCard from '@/features/posts/PostCard.vue'
import { onPostEvent } from '@/features/posts/postEvents'
import PostForm from '@/features/posts/PostForm.vue'
import { usePostReactions } from '@/features/posts/usePostReactions'
import { fetchProfile } from '@/features/users/usersApi'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useCursorList } from '@/shared/useCursorList'
import { readLastTab, saveLastTab } from './lastTab'
import { fetchTimeline, type TimelineItem, type TimelineTab } from './timelineApi'
import { timelineItemKey } from './timelineItem'
import { useNewPostCount } from './useNewPostCount'

// タイムライン（S-03）
const { isDesktop } = useScreenWidth()
const userId = useAuthStore().user?.id ?? 0

const tab = ref<TimelineTab>(readLastTab(userId))
const reactions = usePostReactions()

const { items, status, loadingMore, moreError, hasMore, headCursor, load, loadMore } =
  useCursorList<TimelineItem>(async (cursor) => {
    const mark = reactions.mark()
    const page = await fetchTimeline(tab.value, cursor)
    reactions.learn(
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

// 空のときの文言。「フォロー中」は誰もフォローしていないか、「グループ」は参加中のグループが
// ないかで分ける。分かるまでは何も出さない
const NO_POSTS = 'まだ投稿がありません'
const NOBODY_FOLLOWED =
  'まだ誰もフォローしていません。『すべて』や検索から、気になる人を探してみましょう'
const NO_GROUP_POSTS = 'まだグループの投稿がありません'
const NO_GROUPS = 'まだグループに参加していません'

async function followingMessage() {
  try {
    return (await fetchProfile('me')).followingCount === 0 ? NOBODY_FOLLOWED : NO_POSTS
  } catch {
    return NO_POSTS // 数が読めないとき
  }
}

async function groupsMessage() {
  try {
    return (await fetchPostableGroups()).length === 0 ? NO_GROUPS : NO_GROUP_POSTS
  } catch {
    return NO_GROUP_POSTS // 参加中のグループが読めないとき
  }
}

const empty = computed(() => status.value === 'ready' && items.value.length === 0 && !hasMore.value)
const checkedMessage = ref<string | null>(null) // 調べて決めた文言（「すべて」以外）
const emptyMessage = computed(() => (tab.value === 'all' ? NO_POSTS : checkedMessage.value))

// 見張るのは「空のときのタブ」（空でなければ null）。空かどうかだけを見ると、「フォロー中」と
// 「グループ」で前の答えを使い回してしまう。
// flush は既定のまま（'sync' にすると、タブを替えてから読み直すまでの間に、余分に調べる）
let asked = 0
watch(
  () => (empty.value ? tab.value : null),
  async (emptyTab) => {
    asked += 1
    const current = asked
    checkedMessage.value = null
    if (emptyTab === null || emptyTab === 'all') return
    const message = await (emptyTab === 'following' ? followingMessage() : groupsMessage())
    if (current === asked) checkedMessage.value = message
  },
)

// 作った投稿は、今のタブに出るものだけを一番上へ。
// headCursor は動かさない（間に入った他人の投稿を数え落とさないように）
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
  // 「グループ」はグループの投稿だけ、ほかのタブはグループの外の投稿だけ
  if ((tab.value === 'groups') !== (event.post.group !== null)) return
  if (status.value !== 'ready') {
    void load()
    return
  }
  // 同じ投稿のリポストの行は残す
  items.value = [
    { kind: 'post', post: event.post },
    ...items.value.filter((item) => item.kind !== 'post' || item.post.id !== event.post.id),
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
      <v-tab
        id="timeline-tab-groups"
        value="groups"
        aria-controls="timeline-tabpanel"
        @click="select('groups')"
      >
        グループ
      </v-tab>
    </v-tabs>

    <section id="timeline-tabpanel" role="tabpanel" :aria-labelledby="`timeline-tab-${tab}`">
      <div v-if="count > 0" class="new">
        <v-btn variant="tonal" color="primary" block data-test="new-posts" @click="showNew">
          新しい投稿 {{ count >= 100 ? '100件以上' : `${count}件` }}
        </v-btn>
      </div>

      <div v-if="isDesktop" class="composer">
        <PostForm />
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
          <v-btn
            v-if="emptyMessage === NO_GROUPS"
            class="mt-4"
            color="primary"
            to="/groups?tab=explore"
            data-test="find-groups"
          >
            グループを探す
          </v-btn>
        </div>
      </template>
      <template v-else>
        <PostCard
          v-for="item in items"
          :key="timelineItemKey(item)"
          :post="item.post"
          :reposted-by="item.kind === 'repost' ? item.repostedBy : undefined"
        />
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
