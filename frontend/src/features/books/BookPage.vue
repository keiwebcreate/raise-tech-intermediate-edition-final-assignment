<script setup lang="ts">
import { mdiAccountCircle, mdiMenuDown } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import BookshelfEntryDialog from '@/features/bookshelf/BookshelfEntryDialog.vue'
import type { BookshelfEntry } from '@/features/bookshelf/bookshelfApi'
import { statusLabel } from '@/features/bookshelf/status'
import { toApiError } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useCursorList } from '@/shared/useCursorList'
import BookCover from './BookCover.vue'
import BookCredit from './BookCredit.vue'
import { fetchBook, fetchReviews, type BookDetail, type Review } from './booksApi'
import StarRating from './StarRating.vue'

// 本のページ（S-09）。今は「感想」だけ。「投稿」「イベント」のタブは、その機能ができたら足す
const route = useRoute()

// ほかの画面へ移る途中は null
const bookId = computed(() => (route.name === 'book' ? Number(route.params.id) : null))

const book = ref<BookDetail | null>(null)
const state = ref<'loading' | 'ready' | 'notFound' | 'failed'>('loading')
let shownId = 0

const {
  items: reviews,
  status: reviewStatus,
  loadingMore,
  moreError,
  hasMore,
  load: loadReviews,
  loadMore,
} = useCursorList<Review>((cursor) => fetchReviews(shownId, cursor))

let generation = 0

async function loadBook() {
  generation += 1
  const current = generation
  try {
    const detail = await fetchBook(shownId)
    if (current !== generation) return
    book.value = detail
    state.value = 'ready'
  } catch (failure) {
    if (current !== generation) return
    if (book.value) return // 保存後の読み直しの失敗では、画面を残す
    state.value = toApiError(failure).code === 'BOOK_NOT_FOUND' ? 'notFound' : 'failed'
  }
}

function open(id: number) {
  shownId = id
  book.value = null
  state.value = 'loading'
  void loadBook()
  void loadReviews()
}

watch(
  bookId,
  (id) => {
    if (id !== null) open(id)
  },
  { immediate: true },
)

const shelfTarget = ref<{ book: BookDetail; entry: BookshelfEntry | null } | null>(null)

function openShelf() {
  if (book.value) shelfTarget.value = { book: book.value, entry: book.value.myEntry }
}

// 保存・外したあとは、平均・人数・感想も変わるので読み直す（画面は消さない）。
// 先に自分の記録を書き換える。読み直しに失敗して古いままだと、空のモーダルで開き直して上書きしてしまう
function refresh(myEntry: BookshelfEntry | null) {
  if (book.value) book.value = { ...book.value, myEntry }
  void loadBook()
  void loadReviews()
}

const publication = computed(() =>
  [book.value?.publisher, book.value?.publishedYear && `${book.value.publishedYear}年`]
    .filter(Boolean)
    .join('・'),
)
</script>

<template>
  <div>
    <v-skeleton-loader v-if="state === 'loading'" type="article" />
    <p v-else-if="state === 'notFound'" class="text-center pa-8">この本は見つかりません</p>
    <div v-else-if="state === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">読み込みに失敗しました</p>
      <v-btn color="primary" data-test="reload" @click="open(shownId)">もう一度読み込む</v-btn>
    </div>

    <template v-else-if="book">
      <section class="head">
        <BookCover :title="book.title" size="large" />
        <div class="info">
          <h2>{{ book.title }}</h2>
          <p v-if="book.authors">{{ book.authors }}</p>
          <p v-if="publication" class="text-medium-emphasis">{{ publication }}</p>
          <p v-if="book.isbn13" class="text-medium-emphasis">ISBN {{ book.isbn13 }}</p>
          <p v-if="book.ratingAverage !== null" class="average">
            ★{{ book.ratingAverage.toFixed(1) }}（{{ book.ratingCount }}人）
          </p>
          <p v-else class="text-medium-emphasis">まだ評価はありません</p>
          <p class="text-medium-emphasis">
            読了 {{ book.statusCounts.read }}人・読書中 {{ book.statusCounts.reading }}人・読みたい
            {{ book.statusCounts.wantToRead }}人
          </p>
          <v-btn
            class="mt-3"
            color="primary"
            :variant="book.myEntry ? 'outlined' : 'flat'"
            :append-icon="book.myEntry ? mdiMenuDown : undefined"
            :aria-label="
              book.myEntry ? `本棚の記録：${statusLabel(book.myEntry.status)}` : undefined
            "
            data-test="shelf"
            @click="openShelf"
          >
            {{ book.myEntry ? statusLabel(book.myEntry.status) : '本棚に入れる' }}
          </v-btn>
        </div>
      </section>

      <section aria-labelledby="reviews-heading">
        <h2 id="reviews-heading" class="heading">感想</h2>
        <v-skeleton-loader v-if="reviewStatus === 'loading'" type="list-item-avatar-three-line" />
        <div v-else-if="reviewStatus === 'failed'" class="text-center pa-4">
          <p role="alert" class="mb-2">読み込みに失敗しました</p>
          <v-btn variant="outlined" color="primary" @click="loadReviews">もう一度読み込む</v-btn>
        </div>
        <p v-else-if="reviews.length === 0" class="text-center text-medium-emphasis pa-6">
          まだ感想はありません
        </p>
        <ul v-else class="reviews">
          <li v-for="item in reviews" :key="item.user.id" class="review">
            <v-avatar size="32">
              <v-img v-if="item.user.iconUrl" :src="item.user.iconUrl" alt="" />
              <v-icon v-else :icon="mdiAccountCircle" size="32" />
            </v-avatar>
            <div class="body">
              <div class="by">
                <RouterLink :to="`/users/${item.user.username}`">
                  {{ item.user.displayName }}
                </RouterLink>
                <span class="text-medium-emphasis">@{{ item.user.username }}</span>
                <StarRating v-if="item.rating" :rating="item.rating" class="ml-auto" />
              </div>
              <p class="text">{{ item.review }}</p>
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

      <BookCredit v-if="book.source === 'ndl'" />
      <BookshelfEntryDialog
        :target="shelfTarget"
        @close="shelfTarget = null"
        @saved="refresh"
        @removed="refresh(null)"
      />
    </template>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  gap: 16px;
  padding: 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.info {
  min-width: 0;
  overflow-wrap: anywhere;
}
.info h2 {
  margin: 0 0 4px;
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif;
  font-size: 1.375rem;
  line-height: 1.4;
}
.info p {
  margin: 0;
  font-size: 0.875rem;
}
.info .average {
  margin-top: 8px;
  font-size: 1.125rem;
  font-weight: 700;
}
.heading {
  margin: 0;
  padding: 12px 16px 0;
  font-size: 1rem;
}
.reviews {
  margin: 0;
  padding: 0;
  list-style: none;
}
.review {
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
.by {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
  font-size: 0.875rem;
}
.text {
  margin: 2px 0 0;
  white-space: pre-wrap;
}
/* スマホは、色カードを上に小さく置いて縦に並べる */
@media (max-width: 767px) {
  .head {
    flex-direction: column;
  }
}
</style>
