<script setup lang="ts">
import { mdiBookPlusOutline, mdiClose } from '@mdi/js'
import { computed, ref, shallowRef } from 'vue'

import BookCover from '@/features/books/BookCover.vue'
import BookPickerDialog from '@/features/books/BookPickerDialog.vue'
import type { AttachedBook } from '@/features/books/booksApi'
import { useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { countCharacters, trimContent } from '@/shared/text'
import { emitPostEvent } from './postEvents'
import { POST_MAX_LENGTH } from './postLimits'
import { createPost, updatePost, type Post } from './postsApi'

// 投稿の入力欄（タイムラインの上の欄と、M-01 で共用）。post があれば編集。
// initialBook・initialContent は、新しい投稿にはじめから入れておくもの。notice は入力の上に出す注意
const props = defineProps<{
  post?: Post
  initialBook?: AttachedBook
  initialContent?: string
  notice?: string
}>()
const emit = defineEmits<{ done: [] }>()

const snackbar = useSnackbarStore()
// 作成と編集で失敗の文言が違う。この部品は開くたびに作り直す（中で切り替えない）
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: props.post
    ? SAVE_FAILED_MESSAGE
    : '投稿に失敗しました。時間をおいて再度お試しください',
})

const initial = props.post?.content ?? props.initialContent ?? ''
const content = ref(initial)
const trimmed = computed(() => trimContent(content.value))
const remaining = computed(() => POST_MAX_LENGTH - countCharacters(trimmed.value))
const canSubmit = computed(() => trimmed.value !== '' && remaining.value >= 0)

// 付ける本（1冊）。表紙の画像は出さず、いつも色カード（N-25）
const book = shallowRef<AttachedBook | null>(props.post?.book ?? props.initialBook ?? null)
const initialBookId = book.value?.id ?? null
const bookChanged = computed(() => (book.value?.id ?? null) !== initialBookId)
const picking = ref(false)

function onSubmit() {
  if (!canSubmit.value) return
  return submit({}, async () => {
    if (props.post) {
      const saved = await updatePost(props.post.id, {
        content: content.value,
        bookId: bookChanged.value ? (book.value?.id ?? null) : undefined,
      })
      emitPostEvent({ type: 'updated', post: saved })
      snackbar.show('投稿を更新しました')
    } else {
      const created = await createPost({ content: content.value, bookId: book.value?.id })
      emitPostEvent({ type: 'created', post: created })
      snackbar.show('投稿しました')
      content.value = ''
      book.value = null // 上の入力欄は開いたまま。次の投稿に付いていかないように
    }
    emit('done')
  })
}

// 閉じる前の確認に使う
defineExpose({
  dirty: computed(() => content.value !== initial || bookChanged.value),
  submitting,
})
</script>

<template>
  <form ref="form" novalidate @submit.prevent="onSubmit">
    <v-alert v-if="message" type="error" variant="tonal" class="mb-3">{{ message }}</v-alert>
    <p v-if="notice" class="notice" data-test="notice">{{ notice }}</p>
    <v-textarea
      v-model="content"
      name="content"
      aria-label="本文"
      placeholder="いまどうしてる？"
      variant="plain"
      rows="3"
      auto-grow
      :readonly="submitting"
      :error-messages="errors.content"
      hide-details="auto"
    />
    <div v-if="book" class="book" data-test="attached-book">
      <BookCover :title="book.title" />
      <span class="book-text">
        <span class="book-title">{{ book.title }}</span>
        <small v-if="book.authors" class="book-authors">{{ book.authors }}</small>
      </span>
      <v-btn
        :icon="mdiClose"
        variant="text"
        size="small"
        aria-label="本を外す"
        data-test="remove-book"
        :disabled="submitting"
        @click="book = null"
      />
    </div>
    <div class="tools">
      <v-btn
        variant="text"
        color="primary"
        class="attach"
        data-test="attach-book"
        :prepend-icon="mdiBookPlusOutline"
        :disabled="submitting"
        @click="picking = true"
      >
        本を付ける
      </v-btn>
      <span
        class="remaining"
        data-test="remaining"
        :class="{ warning: remaining >= 0 && remaining <= 20, over: remaining < 0 }"
      >
        残り {{ remaining }}
      </span>
      <v-btn
        type="submit"
        color="primary"
        rounded="pill"
        :loading="submitting"
        :disabled="submitting || !canSubmit"
      >
        {{ post ? '保存する' : '投稿する' }}
      </v-btn>
    </div>
    <!-- モーダルは body の下に出るので、中のフォームは入れ子にならない -->
    <BookPickerDialog v-model="picking" @pick="book = $event" />
  </form>
</template>

<style scoped>
.notice {
  margin: 0;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.book {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 4px 0 8px;
  padding: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}
.book-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.book-title {
  font-weight: 700;
}
.book-authors {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 16px;
}
/* 「本を付ける」は左、残りの文字数と投稿のボタンは右 */
.attach {
  margin-right: auto;
}
/* とても狭い画面（320px など）でも1段に収める：「本を付ける」の絵を省き、間隔を詰める */
@media (max-width: 359px) {
  .tools {
    column-gap: 8px;
  }
  .attach {
    padding: 0 4px;
  }
  .attach :deep(.v-btn__prepend) {
    display: none;
  }
}
.remaining {
  font-size: 0.8125rem;
}
.remaining.warning {
  color: #8a6100;
  font-weight: 700;
}
.remaining.over {
  color: rgb(var(--v-theme-error));
  font-weight: 700;
}
</style>
