<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { statusLabel } from '@/features/bookshelf/status'
import { ignoreComposingEnter } from '@/shared/form/useForm'
import { useCursorList } from '@/shared/useCursorList'
import BookCover from './BookCover.vue'
import BookCredit from './BookCredit.vue'
import { searchBooks, type Book, type BookCandidate } from './booksApi'
import ManualBookForm from './ManualBookForm.vue'

// 本の検索欄・結果・手入力。検索の画面（S-08）と、本を選ぶ（M-07）で共用する。
// 探す言葉は呼ぶ側が持つ（画面は URL に入れ、モーダルは入れない）。null のあいだは何も変えない
const props = defineProps<{ query: string | null }>()
const emit = defineEmits<{ search: [string]; created: [Book] }>()
defineSlots<{
  title(props: { item: BookCandidate }): unknown
  actions(props: { item: BookCandidate }): unknown
}>()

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
  () => props.query,
  (text) => {
    if (text === null) return
    words.value = text
    if (text) run(text)
    else reset()
  },
  { immediate: true },
)

function onSubmit() {
  const text = words.value.trim()
  if (!text || busy.value) return
  // 同じ言葉で探し直すときは query が変わらないので、直接探す
  if (text === props.query) run(text)
  else emit('search', text)
}

const manualOpen = ref(false)
function onCreated(book: Book) {
  manualOpen.value = false
  emit('created', book)
}

const details = (item: BookCandidate) =>
  [item.publisher, item.publishedYear && `${item.publishedYear}年`].filter(Boolean).join('・')

// 結果の行を、探し直さずに書き換える
function patch(match: (item: BookCandidate) => boolean, changes: Partial<BookCandidate>) {
  items.value = items.value.map((item) => (match(item) ? { ...item, ...changes } : item))
}
defineExpose({ patch })
</script>

<template>
  <div>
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
          <slot name="title" :item="item" />
          <p v-if="item.authors">{{ item.authors }}</p>
          <p v-if="details(item)" class="text-medium-emphasis">{{ details(item) }}</p>
          <div class="actions">
            <v-chip v-if="item.myStatus" size="small" color="primary" data-test="my-status">
              {{ statusLabel(item.myStatus) }}
            </v-chip>
            <slot name="actions" :item="item" />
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
  </div>
</template>

<style scoped>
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
