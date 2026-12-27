<script setup lang="ts">
import { mdiAccountCircle, mdiCalendarBlankOutline, mdiLock } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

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
import { SHELF_STATUSES, statusLabel } from '@/features/bookshelf/status'
import { toApiError } from '@/shared/api/errors'
import { formatMonth } from '@/shared/date'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { useCursorList } from '@/shared/useCursorList'
import ReviewText from './ReviewText.vue'
import { fetchProfile, type UserProfile } from './usersApi'

// プロフィール（S-05）。今は「本棚」だけ。「投稿」「記事」のタブは、その機能ができたら足す
const route = useRoute()
const router = useRouter()
const pageTitle = usePageTitleStore()
const follows = useFollowStore()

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
// 絞り込みは URL の status。知らない値は「すべて」
const filter = computed<ShelfFilter>(
  () => FILTERS.find((item) => item.value === route.query.status)?.value ?? 'all',
)

const profile = ref<UserProfile | null>(null)
const state = ref<'loading' | 'ready' | 'notFound' | 'failed'>('loading')
let shownName = ''
let shownFilter: ShelfFilter = 'all'

const {
  items,
  status: listStatus,
  loadingMore,
  moreError,
  hasMore,
  load,
  loadMore,
} = useCursorList<BookshelfEntry>((cursor) => fetchShelf(shownName, shownFilter, cursor))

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

function open() {
  profile.value = null
  state.value = 'loading'
  void loadProfile()
  void load()
}

watch(
  [username, filter],
  ([name, nextFilter], [previousName]) => {
    if (name === null) return
    shownName = name
    shownFilter = nextFilter
    if (name !== previousName) open()
    else void load()
  },
  { immediate: true },
)

function setFilter(value: ShelfFilter) {
  void router.replace({ path: route.path, query: { tab: 'bookshelf', status: value } })
}

const shelfTarget = ref<{ book: BookshelfEntry['book']; entry: BookshelfEntry } | null>(null)

// 自分の本は記録のモーダル、他の人の本は本のページ
function openEntry(entry: BookshelfEntry) {
  if (profile.value?.isMe) shelfTarget.value = { book: entry.book, entry }
  else void router.push(`/books/${entry.book.id}`)
}

// 保存・外したあとは、一覧はその1件だけ書き換え（下まで見ていた位置を保つ）、冊数は読み直す
function onSaved(saved: BookshelfEntry) {
  const stays = shownFilter === 'all' || saved.status === shownFilter
  items.value = items.value.flatMap((item) => {
    if (item.id !== saved.id) return [item]
    return stays ? [saved] : []
  })
  void loadProfile()
}
function onRemoved(bookId: number) {
  items.value = items.value.filter((item) => item.book.id !== bookId)
  void loadProfile()
}
</script>

<template>
  <div>
    <v-skeleton-loader v-if="state === 'loading'" type="list-item-avatar-three-line" />
    <p v-else-if="state === 'notFound'" class="text-center pa-8">このアカウントは存在しません</p>
    <div v-else-if="state === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">読み込みに失敗しました</p>
      <v-btn color="primary" data-test="reload" @click="open">もう一度読み込む</v-btn>
    </div>

    <template v-else-if="profile">
      <section class="profile">
        <div class="icon-row">
          <v-avatar size="80">
            <v-img v-if="profile.iconUrl" :src="profile.iconUrl" alt="" />
            <v-icon v-else :icon="mdiAccountCircle" size="80" />
          </v-avatar>
          <FollowButton :user="profile" />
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

      <section aria-labelledby="shelf-heading">
        <h2 id="shelf-heading" class="heading">本棚</h2>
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

        <v-skeleton-loader v-if="listStatus === 'loading'" type="list-item-avatar-three-line" />
        <div v-else-if="listStatus === 'failed'" class="text-center pa-4">
          <p role="alert" class="mb-2">読み込みに失敗しました</p>
          <v-btn variant="outlined" color="primary" @click="load">もう一度読み込む</v-btn>
        </div>
        <div
          v-else-if="items.length === 0 && !hasMore"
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
          <li v-for="entry in items" :key="entry.id" class="entry" data-test="entry">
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
          :has-more="hasMore"
          :loading="loadingMore"
          :failed="moreError !== null"
          @load="loadMore"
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
.heading {
  margin: 0;
  padding: 12px 16px 0;
  font-size: 1rem;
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
