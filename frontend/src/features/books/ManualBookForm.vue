<script setup lang="ts">
import { reactive } from 'vue'

import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { createBook, type Book } from './booksApi'

// 本を手で入れる（BK-08）。入力の決まりはサーバーが確かめる（book.md 4.3）
const emit = defineEmits<{ created: [Book] }>()

const empty = { title: '', authors: '', publisher: '', publishedYear: '', isbn: '' }
const input = reactive({ ...empty })
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: SAVE_FAILED_MESSAGE,
})

function onSubmit() {
  return submit({}, async () => {
    // 全角の数字で入れても通るように、そろえて送る
    const publishedYear = input.publishedYear.normalize('NFKC').trim()
    const book = await createBook({ ...input, publishedYear })
    Object.assign(input, empty)
    emit('created', book)
  })
}
</script>

<template>
  <form
    ref="form"
    data-test="manual"
    novalidate
    aria-label="本を手で入れる"
    @submit.prevent="onSubmit"
    @keydown.enter="ignoreComposingEnter"
  >
    <v-alert v-if="message" type="error" variant="tonal" class="mb-4">{{ message }}</v-alert>
    <v-text-field
      v-model="input.title"
      name="title"
      label="題名"
      :error-messages="errors.title"
      class="mb-2"
    />
    <v-text-field
      v-model="input.authors"
      name="authors"
      label="著者"
      :error-messages="errors.authors"
      class="mb-2"
    />
    <v-text-field
      v-model="input.publisher"
      name="publisher"
      label="出版社"
      :error-messages="errors.publisher"
      class="mb-2"
    />
    <v-text-field
      v-model="input.publishedYear"
      name="publishedYear"
      label="出版年"
      inputmode="numeric"
      :error-messages="errors.publishedYear"
      class="mb-2"
    />
    <v-text-field
      v-model="input.isbn"
      name="isbn"
      label="ISBN"
      :error-messages="errors.isbn"
      class="mb-2"
    />
    <v-btn type="submit" color="primary" block :loading="submitting" :disabled="submitting">
      入れる
    </v-btn>
  </form>
</template>
