<script setup lang="ts">
import { mdiHome } from '@mdi/js'
</script>

<template>
  <!-- 見つからない画面（S-19） -->
  <v-container class="text-center py-12">
    <p class="text-h5 mb-6">ページが見つかりません</p>
    <v-btn to="/" color="primary" :prepend-icon="mdiHome">ホームへ戻る</v-btn>
  </v-container>
</template>
