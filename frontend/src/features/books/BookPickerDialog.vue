<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { nextTick, onUnmounted, ref, watch } from 'vue'

import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { bookActionMessage } from './bookActionMessage'
import { importBook, type AttachedBook, type Book, type BookCandidate } from './booksApi'
import BookSearchPanel from './BookSearchPanel.vue'

// 本を選ぶ（M-07）。選んだ本を返して閉じる。スマホは全画面
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ pick: [AttachedBook] }>()

const snackbar = useSnackbarStore()
const { isMobile } = useScreenWidth()

const query = ref('')
const acting = ref(false)
let opening = { closed: false } // 開くたびに1つ。閉じたあとに届いた返事は使わない

// 開くボタンを Vuetify に渡していないので、閉じたあとのフォーカスは自分で戻す
let returnTo: HTMLElement | null = null

watch(open, async (value) => {
  opening.closed = true
  opening = { closed: false }
  query.value = ''
  acting.value = false
  if (value) {
    returnTo = document.activeElement as HTMLElement | null
    return
  }
  await nextTick()
  returnTo?.focus({ preventScroll: true })
})
onUnmounted(() => (opening.closed = true))

function done(book: AttachedBook) {
  emit('pick', book)
  open.value = false
}

// まだ取り込んでいない本は、先に取り込んで ID をもらう（book.md 8.3）
async function resolve(item: BookCandidate): Promise<AttachedBook> {
  if (item.bookId === null) return importBook(item.ndlId)
  return { id: item.bookId, title: item.title, authors: item.authors }
}

// 2回押しても1回だけ動かす
async function choose(item: BookCandidate) {
  if (acting.value) return
  acting.value = true
  const current = opening
  try {
    const book = await resolve(item)
    if (!current.closed) done(book)
  } catch (failure) {
    if (!current.closed) snackbar.show(bookActionMessage(failure))
  } finally {
    if (!current.closed) acting.value = false
  }
}

const onCreated = (book: Book) => done(book)
</script>

<template>
  <v-dialog v-model="open" :fullscreen="isMobile" max-width="600" scrollable aria-label="本を選ぶ">
    <v-card v-if="open">
      <div class="head">
        <h2 class="heading">本を選ぶ</h2>
        <v-btn
          :icon="mdiClose"
          variant="text"
          aria-label="閉じる"
          data-test="close-picker"
          @click="open = false"
        />
      </div>
      <v-card-text class="pa-0">
        <BookSearchPanel :query="query" @search="(text) => (query = text)" @created="onCreated">
          <template #title="{ item }">
            <strong>{{ item.title }}</strong>
          </template>
          <template #actions="{ item }">
            <v-btn
              variant="outlined"
              color="primary"
              size="small"
              data-test="pick-book"
              :aria-label="`選ぶ（${item.title}）`"
              :disabled="acting"
              @click="choose(item)"
            >
              選ぶ
            </v-btn>
          </template>
        </BookSearchPanel>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 0 16px;
}
.heading {
  margin: 0;
  font-size: 1rem;
}
</style>
