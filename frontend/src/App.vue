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
</script>

<template>
  <v-app>
    <v-main>
      <!-- ログインしているかが分かるまで、画面は出さない -->
      <div v-if="auth.status === 'checking'" class="d-flex justify-center pa-8">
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
