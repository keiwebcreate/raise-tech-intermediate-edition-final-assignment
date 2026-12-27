<script setup lang="ts">
// グループを読むまでの表示。読めたら中身（slot）を出す
defineProps<{ state: 'loading' | 'ready' | 'notFound' | 'failed' }>()
const emit = defineEmits<{ reload: [] }>()
</script>

<template>
  <v-skeleton-loader v-if="state === 'loading'" type="article" aria-label="読み込み中" />
  <p v-else-if="state === 'notFound'" class="text-center pa-8">このグループは見つかりません</p>
  <div v-else-if="state === 'failed'" class="text-center pa-8">
    <p role="alert" class="mb-4">読み込みに失敗しました</p>
    <v-btn color="primary" data-test="reload" @click="emit('reload')">もう一度読み込む</v-btn>
  </div>
  <slot v-else />
</template>
