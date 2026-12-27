<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { computed, ref, watch } from 'vue'

import BookCover from '@/features/books/BookCover.vue'
import type { Book } from '@/features/books/booksApi'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { countCharacters } from '@/shared/text'
import { removeEntry, saveEntry, type BookshelfEntry, type ShelfStatus } from './bookshelfApi'
import StarInput from './StarInput.vue'
import { SHELF_STATUSES } from './status'

// 本棚の記録のモーダル（M-04）。target があるあいだ開く
const props = defineProps<{ target: { book: Book; entry: BookshelfEntry | null } | null }>()
const emit = defineEmits<{ close: []; saved: [BookshelfEntry]; removed: [bookId: number] }>()

const REVIEW_MAX_LENGTH = 1000

const snackbar = useSnackbarStore()
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: SAVE_FAILED_MESSAGE,
})

const status = ref<ShelfStatus | null>(null)
const rating = ref<number | null>(null)
const review = ref('')
const isPublic = ref(true)

const remaining = computed(() => REVIEW_MAX_LENGTH - countCharacters(review.value))

// 開いたときの内容。変えたまま閉じるかを確かめるのに使う
const snapshot = () => JSON.stringify([status.value, rating.value, review.value, isPublic.value])
let opened = ''

watch(
  () => props.target,
  (target) => {
    if (!target) return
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
  if (!target || remaining.value < 0) return
  const chosen = status.value
  return submit(chosen ? {} : { status: '状態を選んでください' }, async () => {
    if (!chosen) return
    const saved = await saveEntry(target.book.id, {
      status: chosen,
      rating: chosen === 'read' ? rating.value : null, // 星は読了のときだけ
      review: review.value,
      isPublic: isPublic.value,
    })
    snackbar.show('本棚に保存しました')
    emit('saved', saved)
    emit('close')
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
        <BookCover :title="target.book.title" />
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
            :disabled="submitting || remaining < 0"
          >
            保存する
          </v-btn>
        </form>
        <div v-if="target.entry" class="text-center mt-3">
          <v-btn
            variant="text"
            color="error"
            data-test="remove"
            :disabled="submitting"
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
