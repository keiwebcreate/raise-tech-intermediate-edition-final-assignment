<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import AppLayout from '@/shared/layout/AppLayout.vue'
import { reloadPage } from '@/shared/reload'

const auth = useAuthStore()
const route = useRoute()

// ログイン・新規登録（guest）には、メニューを出さない（screen-design.md 3.1）
const withMenu = computed(() => auth.user !== null && route.meta.access !== 'guest')
// ログアウト・期限切れでは、ログイン画面へ移る前に user が空になる。
// その一瞬、ログインが要る画面を作り直さない（作り直すと、もう一度読みに行く）
const needsLogin = computed(() => auth.user === null && route.meta.access === undefined)
</script>

<template>
  <v-app>
    <v-main>
      <!-- ログインしているかが分かるまでと、ログイン画面へ移るまでは、画面を出さない -->
      <div
        v-if="auth.status === 'checking' || (auth.status === 'ready' && needsLogin)"
        class="d-flex justify-center pa-8"
      >
        <v-progress-circular indeterminate color="primary" aria-label="読み込み中" />
      </div>
      <v-container v-else-if="auth.status === 'failed'" class="text-center">
        <p role="alert" class="mb-4">読み込みに失敗しました</p>
        <v-btn color="primary" @click="reloadPage">もう一度読み込む</v-btn>
      </v-container>
      <AppLayout v-else-if="withMenu" :key="auth.user?.id">
        <RouterView />
      </AppLayout>
      <RouterView v-else />
    </v-main>
  </v-app>
</template>
