<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BookshelfEntryDialog from '@/features/bookshelf/BookshelfEntryDialog.vue'
import type { BookshelfEntry } from '@/features/bookshelf/bookshelfApi'
import { statusLabel } from '@/features/bookshelf/status'
import { toApiError } from '@/shared/api/errors'
import { ignoreComposingEnter } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useCursorList } from '@/shared/useCursorList'
import BookCover from './BookCover.vue'
import BookCredit from './BookCredit.vue'
import { fetchBook, importBook, searchBooks, type Book, type BookCandidate } from './booksApi'
import ManualBookForm from './ManualBookForm.vue'

// 検索の画面（S-08）。今は「本」だけ。タブは、ほかの検索ができたら足す
const route = useRoute()
const router = useRouter()
const snackbar = useSnackbarStore()

// 探している言葉は URL に入れる（戻る・再読み込みでも同じ結果）。ほかの画面へ移る途中は null
const query = computed(() => {
  if (route.name !== 'search') return null
  return typeof route.query.q === 'string' ? route.query.q.trim() : ''
})

const words = ref('')
let searched = '' // 今の結果の言葉（続きも同じ言葉で聞く）
const { items, status, error, loadingMore, moreError, hasMore, load, loadMore, reset } =
  useCursorList<BookCandidate>((cursor) => searchBooks(searched, cursor))

// 返事を待つあいだは、次を送らない（サーバーが NDL を同時に待てるのは2つまで）
const busy = computed(() => status.value === 'loading' || loadingMore.value)

function run(text: string) {
  searched = text
  void load()
}

watch(
  query,
  (text) => {
    if (text === null) return
    words.value = text
    if (text) run(text)
    else reset()
  },
  { immediate: true },
)

async function onSubmit() {
  const text = words.value.trim()
  if (!text || busy.value) return
  // 同じ言葉で探し直すときは URL が変わらないので、直接探す
  if (text === query.value) run(text)
  else await router.push({ path: '/search', query: { tab: 'books', q: text } })
}

// 結果の行を、探し直さずに書き換える
function patch(match: (item: BookCandidate) => boolean, changes: Partial<BookCandidate>) {
  items.value = items.value.map((item) => (match(item) ? { ...item, ...changes } : item))
}

const acting = ref(false)
const shelfTarget = ref<{ book: Book; entry: BookshelfEntry | null } | null>(null)

// 本を開く・本棚に入れる。2回押しても1回だけ動かす
async function act(action: () => Promise<void>) {
  if (acting.value) return
  acting.value = true
  try {
    await action()
  } catch (failure) {
    const { status: code, message } = toApiError(failure)
    snackbar.show((code ?? 0) >= 500 ? SAVE_FAILED_MESSAGE : message)
  } finally {
    acting.value = false
  }
}

// まだ取り込んでいない本は、先に取り込んで ID をもらう（book.md 8.3）
async function ensureBookId(item: BookCandidate): Promise<number> {
  if (item.bookId !== null) return item.bookId
  const { id } = await importBook(item.ndlId)
  patch((other) => other.ndlId === item.ndlId, { bookId: id })
  return id
}

// 今の記録を読んでから開く。空のまま開くと、保存で前の星と感想が消える
async function openShelf(bookId: number) {
  const detail = await fetchBook(bookId)
  shelfTarget.value = { book: detail, entry: detail.myEntry }
}

const openBook = (item: BookCandidate) =>
  act(async () => {
    await router.push(`/books/${await ensureBookId(item)}`)
  })
const addToShelf = (item: BookCandidate) => act(async () => openShelf(await ensureBookId(item)))

const manualOpen = ref(false)
// 本はもうできている。このあと失敗したら本のページへ移る（入れ直して2冊にしないように）
async function onCreated(book: Book) {
  manualOpen.value = false
  try {
    await openShelf(book.id)
  } catch {
    await router.push(`/books/${book.id}`)
  }
}

function onSaved(entry: BookshelfEntry) {
  patch((item) => item.bookId === entry.book.id, { myStatus: entry.status })
}
function onRemoved(bookId: number) {
  patch((item) => item.bookId === bookId, { myStatus: null })
}

const details = (item: BookCandidate) =>
  [item.publisher, item.publishedYear && `${item.publishedYear}年`].filter(Boolean).join('・')
</script>

<template>
  <div>
    <h2 class="heading">本</h2>
    <form
      class="search"
      role="search"
      @submit.prevent="onSubmit"
      @keydown.enter="ignoreComposingEnter"
    >
      <v-text-field v-model="words" name="q" label="題名か ISBN で探す" hide-details />
      <v-btn
        type="submit"
        color="primary"
        size="large"
        data-test="search"
        :disabled="!words.trim() || busy"
      >
        検索
      </v-btn>
    </form>

    <div v-if="status === 'loading'" class="px-4" role="status">
      <p class="mb-2">探しています…</p>
      <v-progress-linear indeterminate color="primary" aria-hidden="true" />
    </div>
    <v-alert v-else-if="status === 'failed'" type="error" variant="tonal" class="mx-4">
      {{ error?.fieldErrors.q ?? error?.message }}
    </v-alert>
    <p v-else-if="status === 'ready' && items.length === 0 && !hasMore" class="px-4" role="status">
      「{{ query }}」に一致する本は見つかりませんでした
    </p>

    <ul v-if="items.length" class="results">
      <li v-for="item in items" :key="item.ndlId" class="result" data-test="result">
        <BookCover :title="item.title" />
        <div class="body">
          <button type="button" class="title" data-test="open-book" @click="openBook(item)">
            {{ item.title }}
          </button>
          <p v-if="item.authors">{{ item.authors }}</p>
          <p v-if="details(item)" class="text-medium-emphasis">{{ details(item) }}</p>
          <div class="actions">
            <v-chip v-if="item.myStatus" size="small" color="primary" data-test="my-status">
              {{ statusLabel(item.myStatus) }}
            </v-chip>
            <v-btn
              variant="outlined"
              color="primary"
              size="small"
              data-test="add"
              :aria-label="`本棚に入れる（${item.title}）`"
              :disabled="acting"
              @click="addToShelf(item)"
            >
              本棚に入れる
            </v-btn>
          </div>
        </div>
      </li>
    </ul>

    <div v-if="hasMore" class="text-center py-3">
      <p v-if="moreError" role="alert" class="mb-2">{{ moreError.message }}</p>
      <v-btn
        variant="outlined"
        color="primary"
        data-test="more"
        :loading="loadingMore"
        :disabled="loadingMore"
        @click="loadMore"
      >
        さらに表示
      </v-btn>
    </div>
    <BookCredit v-if="items.length" />

    <div class="manual">
      <v-btn
        variant="text"
        color="primary"
        data-test="open-manual"
        :aria-expanded="manualOpen"
        @click="manualOpen = !manualOpen"
      >
        見つからないときは手で入れる
      </v-btn>
      <ManualBookForm v-if="manualOpen" class="mt-3" @created="onCreated" />
    </div>

    <BookshelfEntryDialog
      :target="shelfTarget"
      @close="shelfTarget = null"
      @saved="onSaved"
      @removed="onRemoved"
    />
  </div>
</template>

<style scoped>
.heading {
  margin: 0;
  padding: 12px 16px 0;
  font-size: 1rem;
}
.search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
}
.results {
  margin: 0;
  padding: 0;
  list-style: none;
}
.result {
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
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}
.manual {
  padding: 8px 16px 24px;
}
</style>
