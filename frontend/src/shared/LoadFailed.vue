<script setup lang="ts">
// 一覧の読み込みに失敗したときの、文と「もう一度読み込む」
defineProps<{ testId: string }>()
const emit = defineEmits<{ reload: [] }>()
</script>

<template>
  <div class="text-center pa-4">
    <p role="alert" class="mb-2">読み込みに失敗しました</p>
    <v-btn variant="outlined" color="primary" :data-test="testId" @click="emit('reload')">
      もう一度読み込む
    </v-btn>
  </div>
</template>
