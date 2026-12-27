<script setup lang="ts">
import { onActivated, onDeactivated, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'

import BookshelfEntryDialog from '@/features/bookshelf/BookshelfEntryDialog.vue'
import type { BookshelfEntry } from '@/features/bookshelf/bookshelfApi'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { bookActionMessage } from './bookActionMessage'
import { fetchBook, importBook, type Book, type BookCandidate } from './booksApi'
import BookSearchPanel from './BookSearchPanel.vue'

// 検索の画面（S-08）の「本」タブ。言葉は呼ぶ側が URL に入れる
defineProps<{ query: string | null }>()
const emit = defineEmits<{ search: [string] }>()

const router = useRouter()
const snackbar = useSnackbarStore()
const panel = useTemplateRef<InstanceType<typeof BookSearchPanel>>('panel')

// 結果の行を、探し直さずに書き換える
function patch(match: (item: BookCandidate) => boolean, changes: Partial<BookCandidate>) {
  panel.value?.patch(match, changes)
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
    snackbar.show(bookActionMessage(failure))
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

// 別のタブへ移っても、この部品は残る（SearchPage の KeepAlive）。
// 離れている間は、本棚のモーダルを出さない（別のタブの上に開いてしまうため）
const shown = ref(true)
onActivated(() => (shown.value = true))
onDeactivated(() => {
  shown.value = false
  shelfTarget.value = null
})

// 今の記録を読んでから開く。空のまま開くと、保存で前の星と感想が消える
async function openShelf(bookId: number) {
  const detail = await fetchBook(bookId)
  if (shown.value) shelfTarget.value = { book: detail, entry: detail.myEntry }
}

const openBook = (item: BookCandidate) =>
  act(async () => {
    await router.push(`/books/${await ensureBookId(item)}`)
  })
const addToShelf = (item: BookCandidate) => act(async () => openShelf(await ensureBookId(item)))

// 本はもうできている。このあと失敗したら本のページへ移る（入れ直して2冊にしないように）
async function onCreated(book: Book) {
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
</script>

<template>
  <div>
    <BookSearchPanel
      ref="panel"
      :query="query"
      @search="(text) => emit('search', text)"
      @created="onCreated"
    >
      <template #title="{ item }">
        <button type="button" class="title" data-test="open-book" @click="openBook(item)">
          {{ item.title }}
        </button>
      </template>
      <template #actions="{ item }">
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
      </template>
    </BookSearchPanel>

    <!-- 離れるときは部品ごと外す（中の確認のモーダルも残さない） -->
    <BookshelfEntryDialog
      v-if="shown"
      :target="shelfTarget"
      @close="shelfTarget = null"
      @saved="onSaved"
      @removed="onRemoved"
    />
  </div>
</template>

<style scoped>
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
