<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { computed, ref, useTemplateRef, watch } from 'vue'

import BookCover from '@/features/books/BookCover.vue'
import type { Book } from '@/features/books/booksApi'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { countCharacters } from '@/shared/text'
import {
  removeEntry,
  saveEntry,
  uploadCover,
  type BookshelfEntry,
  type ShelfStatus,
} from './bookshelfApi'
import { useReadSuggestionStore } from './readSuggestionStore'
import StarInput from './StarInput.vue'
import { SHELF_STATUSES } from './status'

// 本棚の記録のモーダル（M-04）。target があるあいだ開く
const props = defineProps<{ target: { book: Book; entry: BookshelfEntry | null } | null }>()
const emit = defineEmits<{ close: []; saved: [BookshelfEntry]; removed: [bookId: number] }>()

const REVIEW_MAX_LENGTH = 1000
const COVER_MAX_BYTES = 5 * 1024 * 1024

const snackbar = useSnackbarStore()
const readSuggestion = useReadSuggestionStore()
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: SAVE_FAILED_MESSAGE,
})

const status = ref<ShelfStatus | null>(null)
const rating = ref<number | null>(null)
const review = ref('')
const isPublic = ref(true)

const remaining = computed(() => REVIEW_MAX_LENGTH - countCharacters(review.value))

// 表紙。coverUrl は見本に出す画像、coverKey は保存で送る値（undefined は「変えない」）
const coverUrl = ref<string | null>(null)
const coverKey = ref<string | null | undefined>(undefined)
const coverError = ref('')
const uploading = ref(false)
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
let coverRequest = 0 // 送っている間に閉じた・選び直したときの返事は使わない

async function pickCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 同じファイルをもう一度選べるように
  if (!file) return
  coverError.value = ''
  delete errors.value.coverKey
  if (file.size > COVER_MAX_BYTES) {
    coverError.value = '画像は5MBまでです'
    return
  }

  const current = ++coverRequest
  uploading.value = true
  try {
    const uploaded = await uploadCover(file)
    if (current !== coverRequest) return
    coverKey.value = uploaded.key
    coverUrl.value = uploaded.url
  } catch (error) {
    if (current !== coverRequest) return
    const failure = toApiError(error)
    // 返事がない（通信が切れた）・サーバーの失敗は、送る途中の失敗として出す（book.md 6章）
    const sendFailed = failure.status === null || failure.status >= 500
    coverError.value =
      failure.fieldErrors.file ?? (sendFailed ? '画像の送信に失敗しました' : failure.message)
  } finally {
    if (current === coverRequest) uploading.value = false
  }
}

function removeCover() {
  coverUrl.value = null
  // もう付いている表紙を外すときだけ null を送る
  coverKey.value = props.target?.entry?.coverUrl ? null : undefined
  coverError.value = ''
  delete errors.value.coverKey
}

// 開いたときの内容。変えたまま閉じるかを確かめるのに使う
const snapshot = () =>
  JSON.stringify([
    status.value,
    rating.value,
    review.value,
    isPublic.value,
    coverKey.value === undefined ? 'same' : coverKey.value,
  ])
let opened = ''

watch(
  () => props.target,
  (target) => {
    coverRequest += 1
    uploading.value = false
    if (!target) return
    coverUrl.value = target.entry?.coverUrl ?? null
    coverKey.value = undefined
    coverError.value = ''
    status.value = target.entry?.status ?? null
    rating.value = target.entry?.rating ?? null
    review.value = target.entry?.review ?? ''
    isPublic.value = target.entry?.isPublic ?? true
    errors.value = {}
    message.value = ''
    opened = snapshot()
  },
  { immediate: true },
)

const confirmingDiscard = ref(false)
const confirmingRemove = ref(false)
const removing = ref(false)

function requestClose() {
  if (submitting.value || removing.value) return
  if (snapshot() !== opened) confirmingDiscard.value = true
  else emit('close')
}

function discard() {
  confirmingDiscard.value = false
  emit('close')
}

function onSubmit() {
  const { target } = props
  if (!target || remaining.value < 0 || uploading.value) return
  const chosen = status.value
  return submit(chosen ? {} : { status: '状態を選んでください' }, async () => {
    if (!chosen) return
    const saved = await saveEntry(target.book.id, {
      status: chosen,
      rating: chosen === 'read' ? rating.value : null, // 星は読了のときだけ
      review: review.value,
      isPublic: isPublic.value,
      ...(coverKey.value !== undefined && { coverKey: coverKey.value }),
    })
    snackbar.show('本棚に保存しました')
    emit('saved', saved)
    emit('close')
    // 読了に「変えた」ときだけ、感想の投稿をおすすめする（もともと読了の記録を直したときは出さない）
    if (chosen === 'read' && target.entry?.status !== 'read') readSuggestion.suggest(saved)
  })
}

async function remove() {
  const { target } = props
  if (!target || removing.value) return
  removing.value = true
  message.value = ''
  try {
    await removeEntry(target.book.id)
    snackbar.show('本棚から外しました')
    emit('removed', target.book.id)
    emit('close')
  } catch (error) {
    const failure = toApiError(error)
    message.value = (failure.status ?? 0) >= 500 ? SAVE_FAILED_MESSAGE : failure.message
  } finally {
    removing.value = false
    confirmingRemove.value = false
  }
}
</script>

<template>
  <v-dialog
    :model-value="target !== null"
    max-width="520"
    scrollable
    aria-label="本棚の記録"
    @update:model-value="(value) => !value && requestClose()"
  >
    <v-card v-if="target">
      <div class="head">
        <BookCover :title="target.book.title" :image-url="coverUrl" />
        <div class="book">
          <h2>{{ target.book.title }}</h2>
          <p v-if="target.book.authors" class="text-medium-emphasis">{{ target.book.authors }}</p>
        </div>
        <v-btn
          :icon="mdiClose"
          variant="text"
          aria-label="閉じる"
          data-test="close"
          @click="requestClose"
        />
      </div>
      <div class="cover-actions">
        <v-btn
          size="small"
          variant="outlined"
          color="primary"
          :data-test="coverUrl ? 'cover-change' : 'cover-add'"
          :loading="uploading"
          :disabled="uploading || submitting || removing"
          @click="fileInput?.click()"
        >
          {{ coverUrl ? '表紙を変える' : '表紙を付ける' }}
        </v-btn>
        <v-btn
          v-if="coverUrl"
          size="small"
          variant="text"
          data-test="cover-remove"
          :disabled="uploading || submitting || removing"
          @click="removeCover"
        >
          表紙を外す
        </v-btn>
        <input
          ref="fileInput"
          type="file"
          class="d-none"
          accept="image/jpeg,image/png,image/webp"
          aria-label="表紙の画像"
          @change="pickCover"
        />
      </div>
      <p
        v-if="coverError || errors.coverKey"
        role="alert"
        class="cover-error"
        data-test="cover-error"
      >
        {{ coverError || errors.coverKey }}
      </p>
      <v-card-text>
        <v-alert v-if="message" type="error" variant="tonal" class="mb-4">{{ message }}</v-alert>
        <form ref="form" novalidate @submit.prevent="onSubmit">
          <v-radio-group
            v-model="status"
            name="status"
            label="状態"
            inline
            :error-messages="errors.status"
          >
            <v-radio
              v-for="item in SHELF_STATUSES"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </v-radio-group>
          <StarInput v-if="status === 'read'" v-model="rating" :error="errors.rating" />
          <v-textarea
            v-model="review"
            name="review"
            label="感想"
            variant="outlined"
            rows="5"
            :error-messages="errors.review"
            hide-details="auto"
          />
          <p
            class="remaining"
            data-test="remaining"
            :class="{ warning: remaining >= 0 && remaining <= 20, over: remaining < 0 }"
          >
            残り {{ remaining }}
          </p>
          <v-radio-group
            v-model="isPublic"
            name="isPublic"
            label="公開"
            inline
            :error-messages="errors.isPublic"
          >
            <v-radio label="公開" :value="true" />
            <v-radio label="自分だけ" :value="false" />
          </v-radio-group>
          <v-btn
            type="submit"
            color="primary"
            size="large"
            block
            :loading="submitting"
            :disabled="submitting || uploading || remaining < 0"
          >
            保存する
          </v-btn>
        </form>
        <div v-if="target.entry" class="text-center mt-3">
          <v-btn
            variant="text"
            color="error"
            data-test="remove"
            :disabled="submitting || uploading"
            @click="confirmingRemove = true"
          >
            本棚から外す
          </v-btn>
        </div>
      </v-card-text>
    </v-card>
  </v-dialog>

  <ConfirmDialog
    v-model="confirmingDiscard"
    message="編集内容を破棄しますか？"
    confirm-label="破棄する"
    danger
    @confirm="discard"
  />
  <ConfirmDialog
    v-model="confirmingRemove"
    message="本棚から外しますか？ 星と感想も消えます"
    confirm-label="外す"
    danger
    :loading="removing"
    @confirm="remove"
  />
</template>

<style scoped>
.head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 8px 0 24px;
}
.book {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.book h2 {
  margin: 0;
  font-size: 1.125rem;
}
.cover-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 12px 24px 0;
}
.cover-error {
  margin: 4px 0 0;
  padding: 0 24px;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
}
.remaining {
  margin: 4px 0 12px;
  text-align: right;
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
