<script setup lang="ts">
import { reactive } from 'vue'
import { useRouter } from 'vue-router'

import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import AuthCard from './AuthCard.vue'
import { useAuthStore } from './authStore'
import { validateSignup } from './validation'

const auth = useAuthStore()
const router = useRouter()
const input = reactive({
  email: '',
  username: '',
  displayName: '',
  password: '',
  passwordConfirmation: '',
})
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: '登録に失敗しました。時間をおいて再度お試しください',
})

function onSubmit() {
  return submit(validateSignup(input), async () => {
    const { email, username, displayName, password } = input
    await auth.signup({ email, username, displayName, password })
    await router.replace('/')
  })
}
</script>

<template>
  <AuthCard title="新規登録">
    <v-alert v-if="message" type="error" variant="tonal" class="mb-4">{{ message }}</v-alert>

    <form ref="form" novalidate @submit.prevent="onSubmit" @keydown.enter="ignoreComposingEnter">
      <v-text-field
        v-model="input.email"
        label="メールアドレス"
        name="email"
        type="email"
        autocomplete="email"
        autocapitalize="none"
        spellcheck="false"
        :error-messages="errors.email"
        class="mb-2"
      />
      <v-text-field
        v-model="input.username"
        label="ユーザー名"
        name="username"
        autocomplete="username"
        autocapitalize="none"
        spellcheck="false"
        :error-messages="errors.username"
        class="mb-2"
      />
      <v-text-field
        v-model="input.displayName"
        label="表示名"
        name="displayName"
        autocomplete="nickname"
        :error-messages="errors.displayName"
        class="mb-2"
      />
      <v-text-field
        v-model="input.password"
        label="パスワード"
        name="password"
        type="password"
        autocomplete="new-password"
        :error-messages="errors.password"
        class="mb-2"
      />
      <v-text-field
        v-model="input.passwordConfirmation"
        label="パスワード（確認）"
        name="passwordConfirmation"
        type="password"
        autocomplete="new-password"
        :error-messages="errors.passwordConfirmation"
        class="mb-4"
      />
      <v-btn
        type="submit"
        color="primary"
        size="large"
        block
        :loading="submitting"
        :disabled="submitting"
      >
        登録する
      </v-btn>
    </form>

    <p class="text-center mt-5"><RouterLink to="/login">ログイン</RouterLink></p>
  </AuthCard>
</template>
