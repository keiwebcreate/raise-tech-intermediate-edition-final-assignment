<script setup lang="ts">
import { reactive } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import AuthCard from './AuthCard.vue'
import { useAuthStore } from './authStore'
import { safeRedirect } from './redirect'
import { validateLogin } from './validation'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const input = reactive({ email: '', password: '' })
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: 'ログインに失敗しました。時間をおいて再度お試しください',
})

function onSubmit() {
  return submit(
    validateLogin(input),
    async () => {
      await auth.login({ ...input })
      await router.replace(safeRedirect(route.query.redirect))
    },
    // メールアドレスかパスワードが違う・失敗が多すぎるときは、パスワードを入れ直してもらう
    (status) => {
      if (status === 401 || status === 429) input.password = ''
    },
  )
}
</script>

<template>
  <AuthCard title="ログイン">
    <v-alert v-if="auth.sessionExpired" type="info" variant="tonal" class="mb-4">
      ログインの有効期限が切れました。もう一度ログインしてください
    </v-alert>
    <v-alert v-if="auth.withdrawn" type="info" variant="tonal" class="mb-4" data-test="withdrawn">
      退会しました
    </v-alert>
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
        v-model="input.password"
        label="パスワード"
        name="password"
        type="password"
        autocomplete="current-password"
        :error-messages="errors.password"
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
        ログイン
      </v-btn>
    </form>

    <p class="text-center mt-5"><RouterLink to="/signup">新規登録</RouterLink></p>
  </AuthCard>
</template>
