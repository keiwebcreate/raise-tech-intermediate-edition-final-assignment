<script setup lang="ts">
import { mdiCalendarBlankOutline, mdiLock } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { ARTICLE_DRAFTS_PATH } from '@/features/articles/articleLinks'
import { fetchUserArticles } from '@/features/articles/articlesApi'
import { useAuthStore } from '@/features/auth/authStore'
import BookCover from '@/features/books/BookCover.vue'
import StarRating from '@/features/books/StarRating.vue'
import BookshelfEntryDialog from '@/features/bookshelf/BookshelfEntryDialog.vue'
import {
  fetchShelf,
  type BookshelfEntry,
  type ShelfFilter,
  type ShelfStatus,
} from '@/features/bookshelf/bookshelfApi'
import FollowButton from '@/features/follows/FollowButton.vue'
import { useFollowStore } from '@/features/follows/followStore'
import PostCard from '@/features/posts/PostCard.vue'
import { onPostEvent } from '@/features/posts/postEvents'
import PostList from '@/features/posts/PostList.vue'
import type { Post } from '@/features/posts/postsApi'
import { usePostReactions } from '@/features/posts/usePostReactions'
import { SHELF_STATUSES, statusLabel } from '@/features/bookshelf/status'
import { fetchUserPosts, type TimelineItem } from '@/features/timeline/timelineApi'
import { timelineItemKey } from '@/features/timeline/timelineItem'
import { toApiError } from '@/shared/api/errors'
import { formatMonth } from '@/shared/date'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { useCursorList } from '@/shared/useCursorList'
import ReviewText from './ReviewText.vue'
import UserAvatar from './UserAvatar.vue'
import { fetchProfile, type UserProfile } from './usersApi'

// プロフィール（S-05）。タブは「投稿」「記事」「本棚」
const route = useRoute()
const router = useRouter()
const pageTitle = usePageTitleStore()
const follows = useFollowStore()
const reactions = usePostReactions()
const auth = useAuthStore()

const FILTERS: { value: ShelfFilter; label: string }[] = [
  { value: 'all', label: 'すべて' },
  ...SHELF_STATUSES,
]
// 絞り込んで0件のときの文言（本棚が空とは限らない）
const EMPTY_FILTERED: Record<ShelfStatus, string> = {
  want_to_read: '読みたい本はまだありません',
  reading: '読書中の本はまだありません',
  read: '読了の本はまだありません',
}

// ほかの画面へ移る途中は null
const username = computed(() => (route.name === 'profile' ? String(route.params.username) : null))
// タブは URL の tab。知らない値は「投稿」
const tab = computed(() => {
  const value = route.query.tab
  return value === 'articles' || value === 'bookshelf' ? value : 'posts'
})
// 絞り込みは URL の status。知らない値は「すべて」
const filter = computed<ShelfFilter>(
  () => FILTERS.find((item) => item.value === route.query.status)?.value ?? 'all',
)

const profile = ref<UserProfile | null>(null)
const state = ref<'loading' | 'ready' | 'notFound' | 'failed'>('loading')
let shownName = ''
let shownFilter: ShelfFilter = 'all'

const {
  items: entries,
  status: shelfStatus,
  loadingMore: loadingMoreShelf,
  moreError: moreShelfError,
  hasMore: hasMoreShelf,
  load: loadShelf,
  loadMore: loadMoreShelf,
  reset: resetShelf,
} = useCursorList<BookshelfEntry>((cursor) => fetchShelf(shownName, shownFilter, cursor))

const {
  items: posts,
  status: postStatus,
  loadingMore: loadingMorePosts,
  moreError: morePostsError,
  hasMore: hasMorePosts,
  load: loadPosts,
  loadMore: loadMorePosts,
  reset: resetPosts,
} = useCursorList<TimelineItem>(async (cursor) => {
  const mark = reactions.mark()
  const page = await fetchUserPosts(shownName, cursor)
  reactions.learn(
    page.items.map((item) => item.post),
    mark,
  )
  return page
})

const {
  items: articles,
  status: articleStatus,
  loadingMore: loadingMoreArticles,
  moreError: moreArticlesError,
  hasMore: hasMoreArticles,
  load: loadArticles,
  loadMore: loadMoreArticles,
  reset: resetArticles,
} = useCursorList<Post>(async (cursor) => {
  const mark = reactions.mark()
  const page = await fetchUserArticles(shownName, cursor)
  reactions.learn(page.items, mark)
  return page
})

let generation = 0

async function loadProfile() {
  generation += 1
  const current = generation
  const { path } = route
  const mark = follows.mark()
  try {
    const loaded = await fetchProfile(shownName)
    if (current !== generation) return
    follows.learn([loaded], mark)
    profile.value = loaded
    state.value = 'ready'
    pageTitle.set(path, loaded.displayName)
  } catch (failure) {
    if (current !== generation) return
    if (profile.value) return // 保存後の読み直しの失敗では、前の表示を残す
    state.value = toApiError(failure).code === 'USER_NOT_FOUND' ? 'notFound' : 'failed'
  }
}

// 別の人に変わった・読み直すときは、3つの一覧を忘れてから、プロフィールを読む
function open() {
  profile.value = null
  state.value = 'loading'
  shownFilter = 'all' // 前の人の絞り込みは持ち越さない
  resetShelf()
  resetPosts()
  resetArticles()
  void loadProfile()
}

// 一覧は、そのタブを開いたときに読む。本棚は、絞り込みが前に読んだものと違うときも読み直す
function showTab() {
  if (tab.value === 'posts') {
    if (postStatus.value === 'idle') void loadPosts()
  } else if (tab.value === 'articles') {
    if (articleStatus.value === 'idle') void loadArticles()
  } else if (shelfStatus.value === 'idle' || filter.value !== shownFilter) {
    shownFilter = filter.value
    void loadShelf()
  }
}

function reload() {
  open()
  showTab()
}

watch(
  [username, tab, filter],
  ([name], [previousName]) => {
    if (name === null) return
    if (name !== previousName) {
      shownName = name
      open()
    }
    showTab()
  },
  { immediate: true },
)

function setFilter(value: ShelfFilter) {
  void router.replace({ path: route.path, query: { tab: 'bookshelf', status: value } })
}

// 「投稿」の URL には何も付けない。「本棚」へ戻るときは、前の絞り込みのまま
function setTab(value: unknown) {
  if (value === 'bookshelf') setFilter(shownFilter)
  else if (value === 'articles') {
    void router.replace({ path: route.path, query: { tab: 'articles' } })
  } else void router.replace({ path: route.path, query: {} })
}

// この人の投稿だけを一覧に出す。作った投稿は、自分のプロフィールのときだけ
onPostEvent((event) => {
  if (event.type === 'deleted') {
    posts.value = posts.value.filter((item) => item.post.id !== event.id)
    articles.value = articles.value.filter((item) => item.id !== event.id)
    return
  }
  if (event.type === 'updated') {
    posts.value = posts.value.map((item) =>
      item.post.id === event.post.id ? { ...item, post: event.post } : item,
    )
    articles.value = articles.value.map((item) => (item.id === event.post.id ? event.post : item))
    return
  }
  // プロフィールが届く前でも分かるように、URL の名前で見る。
  // 送っている間に人が替わると、前の人の投稿の知らせが届くので、書いた人も確かめる
  const mine = auth.user?.username
  if (username.value?.toLowerCase() !== mine || event.post.author.username !== mine) return
  // まだ読んでいなければ、タブを開いたときに読む。読み込み中・失敗のときは読み直す
  if (postStatus.value === 'idle') return
  if (postStatus.value !== 'ready') {
    void loadPosts()
    return
  }
  // 同じ投稿のリポストの行は残す
  posts.value = [
    { kind: 'post', post: event.post },
    ...posts.value.filter((item) => item.kind !== 'post' || item.post.id !== event.post.id),
  ]
})

const shelfTarget = ref<{ book: BookshelfEntry['book']; entry: BookshelfEntry } | null>(null)

// 自分の本は記録のモーダル、他の人の本は本のページ
function openEntry(entry: BookshelfEntry) {
  if (profile.value?.isMe) shelfTarget.value = { book: entry.book, entry }
  else void router.push(`/books/${entry.book.id}`)
}

// 保存・外したあとは、一覧はその1件だけ書き換え（下まで見ていた位置を保つ）、冊数は読み直す
function onSaved(saved: BookshelfEntry) {
  const stays = shownFilter === 'all' || saved.status === shownFilter
  entries.value = entries.value.flatMap((item) => {
    if (item.id !== saved.id) return [item]
    return stays ? [saved] : []
  })
  void loadProfile()
}
function onRemoved(bookId: number) {
  entries.value = entries.value.filter((item) => item.book.id !== bookId)
  void loadProfile()
}
</script>

<template>
  <div>
    <v-skeleton-loader v-if="state === 'loading'" type="list-item-avatar-three-line" />
    <p v-else-if="state === 'notFound'" class="text-center pa-8">このアカウントは存在しません</p>
    <div v-else-if="state === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">読み込みに失敗しました</p>
      <v-btn color="primary" data-test="reload" @click="reload">もう一度読み込む</v-btn>
    </div>

    <template v-else-if="profile">
      <section class="profile">
        <div class="icon-row">
          <UserAvatar :icon-url="profile.iconUrl" :size="80" />
          <v-btn
            v-if="profile.isMe"
            variant="outlined"
            color="primary"
            rounded="pill"
            to="/settings/profile"
          >
            プロフィールを編集
          </v-btn>
          <FollowButton v-else :user="profile" />
        </div>
        <h2>{{ profile.displayName }}</h2>
        <p class="text-medium-emphasis">
          @{{ profile.username }}
          <small v-if="profile.followedBy" class="followed">フォローされています</small>
        </p>
        <p v-if="profile.bio" class="bio">{{ profile.bio }}</p>
        <p class="text-medium-emphasis joined">
          <v-icon :icon="mdiCalendarBlankOutline" size="small" />
          {{ formatMonth(profile.joinedAt) }}から利用しています
        </p>
        <div class="counts">
          <RouterLink :to="`/users/${profile.username}/following`">
            <b>{{ profile.followingCount }}</b> フォロー
          </RouterLink>
          <RouterLink :to="`/users/${profile.username}/followers`">
            <b>{{ follows.followerCount(profile) }}</b> フォロワー
          </RouterLink>
          <button
            type="button"
            class="read-count"
            data-test="read-count"
            @click="setFilter('read')"
          >
            読了 <b>{{ profile.readCount }}</b>冊
          </button>
        </div>
      </section>

      <v-tabs :model-value="tab" color="primary" grow @update:model-value="setTab">
        <v-tab id="profile-tab-posts" value="posts" aria-controls="profile-tabpanel">投稿</v-tab>
        <v-tab id="profile-tab-articles" value="articles" aria-controls="profile-tabpanel">
          記事
        </v-tab>
        <v-tab id="profile-tab-bookshelf" value="bookshelf" aria-controls="profile-tabpanel">
          本棚
        </v-tab>
      </v-tabs>

      <!-- 中身は、選んだタブの1つだけを出す（id は同じ） -->
      <section
        v-if="tab === 'posts'"
        id="profile-tabpanel"
        role="tabpanel"
        aria-labelledby="profile-tab-posts"
      >
        <v-skeleton-loader v-if="postStatus === 'loading'" type="list-item-avatar-three-line@3" />
        <div v-else-if="postStatus === 'failed'" class="text-center pa-4">
          <p role="alert" class="mb-2">読み込みに失敗しました</p>
          <v-btn variant="outlined" color="primary" data-test="reload-posts" @click="loadPosts">
            もう一度読み込む
          </v-btn>
        </div>
        <p
          v-else-if="posts.length === 0 && !hasMorePosts"
          class="text-center text-medium-emphasis pa-6"
        >
          まだ投稿がありません
        </p>
        <template v-else>
          <PostCard
            v-for="item in posts"
            :key="timelineItemKey(item)"
            :post="item.post"
            :reposted-by="item.kind === 'repost' ? item.repostedBy : undefined"
          />
        </template>
        <InfiniteScroll
          :has-more="hasMorePosts"
          :loading="loadingMorePosts"
          :failed="morePostsError !== null"
          @load="loadMorePosts"
        />
      </section>

      <section
        v-else-if="tab === 'articles'"
        id="profile-tabpanel"
        role="tabpanel"
        aria-labelledby="profile-tab-articles"
      >
        <RouterLink
          v-if="profile.isMe && (profile.draftCount ?? 0) >= 1"
          :to="ARTICLE_DRAFTS_PATH"
          class="draft-count"
          data-test="draft-count"
        >
          下書き（{{ profile.draftCount }}件）
        </RouterLink>
        <PostList
          :status="articleStatus"
          :items="articles"
          empty-text="まだ記事がありません"
          reload-test-id="reload-articles"
          :has-more="hasMoreArticles"
          :loading-more="loadingMoreArticles"
          :more-failed="moreArticlesError !== null"
          @reload="loadArticles"
          @more="loadMoreArticles"
        />
      </section>

      <section v-else id="profile-tabpanel" role="tabpanel" aria-labelledby="profile-tab-bookshelf">
        <div class="filters" role="group" aria-label="絞り込み">
          <button
            v-for="item in FILTERS"
            :key="item.value"
            type="button"
            class="filter"
            :aria-pressed="filter === item.value"
            :data-test="`filter-${item.value}`"
            @click="setFilter(item.value)"
          >
            {{ item.label }}
          </button>
        </div>

        <v-skeleton-loader v-if="shelfStatus === 'loading'" type="list-item-avatar-three-line" />
        <div v-else-if="shelfStatus === 'failed'" class="text-center pa-4">
          <p role="alert" class="mb-2">読み込みに失敗しました</p>
          <v-btn variant="outlined" color="primary" @click="loadShelf">もう一度読み込む</v-btn>
        </div>
        <div
          v-else-if="entries.length === 0 && !hasMoreShelf"
          class="text-center text-medium-emphasis pa-6"
        >
          <p v-if="filter !== 'all'">{{ EMPTY_FILTERED[filter] }}</p>
          <template v-else-if="profile.isMe">
            <p class="mb-4">まだ本棚に本がありません。検索から本を探してみましょう</p>
            <v-btn color="primary" :to="{ path: '/search', query: { tab: 'books' } }">
              本を探す
            </v-btn>
          </template>
          <p v-else>まだ本棚に本がありません</p>
        </div>
        <ul v-else class="entries">
          <li v-for="entry in entries" :key="entry.id" class="entry" data-test="entry">
            <BookCover :title="entry.book.title" :image-url="entry.coverUrl" />
            <div class="body">
              <div class="top">
                <button
                  type="button"
                  class="title"
                  data-test="open-entry"
                  @click="openEntry(entry)"
                >
                  {{ entry.book.title }}
                </button>
                <span class="state">
                  <v-chip size="small" color="primary">{{ statusLabel(entry.status) }}</v-chip>
                  <span v-if="!entry.isPublic" role="img" aria-label="自分だけ">
                    <v-icon :icon="mdiLock" size="small" />
                  </span>
                </span>
              </div>
              <p v-if="entry.book.authors" class="text-medium-emphasis">{{ entry.book.authors }}</p>
              <StarRating v-if="entry.rating" :rating="entry.rating" />
              <ReviewText v-if="entry.review" :text="entry.review" />
            </div>
          </li>
        </ul>
        <InfiniteScroll
          :has-more="hasMoreShelf"
          :loading="loadingMoreShelf"
          :failed="moreShelfError !== null"
          @load="loadMoreShelf"
        />
      </section>
    </template>

    <BookshelfEntryDialog
      :target="shelfTarget"
      @close="shelfTarget = null"
      @saved="onSaved"
      @removed="onRemoved"
    />
  </div>
</template>

<style scoped>
.profile {
  padding: 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  overflow-wrap: anywhere;
}
.profile h2 {
  margin: 8px 0 0;
  font-size: 1.25rem;
}
.profile p {
  margin: 0;
}
.profile .bio {
  margin: 8px 0;
  white-space: pre-wrap;
}
.profile .joined {
  font-size: 0.875rem;
}
.icon-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.followed {
  display: inline-block;
  margin-left: 4px;
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(var(--v-theme-on-surface), 0.06);
}
.counts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 16px;
  margin-top: 4px;
}
.counts a {
  padding: 4px 0;
  color: inherit;
}
.read-count {
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.draft-count {
  display: block;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  color: rgb(var(--v-theme-primary));
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px 16px;
}
.filter {
  min-height: 36px;
  padding: 4px 14px;
  border: 1px solid rgba(var(--v-border-color), 0.4);
  border-radius: 999px;
  background: rgb(var(--v-theme-surface));
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.filter[aria-pressed='true'] {
  border-color: rgb(var(--v-theme-primary));
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}
.entries {
  margin: 0;
  padding: 0;
  list-style: none;
}
.entry {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.body p {
  margin: 0;
  font-size: 0.875rem;
}
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 4px 12px;
}
.state {
  display: flex;
  align-items: center;
  gap: 6px;
}
.title {
  padding: 0;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-primary));
  font: inherit;
  font-weight: 700;
  text-align: left;
  text-decoration: underline;
  cursor: pointer;
}
</style>
