<script setup lang="ts">
import { mdiLockOutline } from '@mdi/js'

// 「出す場所」の名前（一覧と、選んだあとの表示で同じ形）。承認制は鍵と、読み上げる文字を付ける
defineProps<{ name: string; approval: boolean }>()
</script>

<template>
  <span class="place-name">
    <span class="text">{{ name }}</span>
    <template v-if="approval">
      <v-icon :icon="mdiLockOutline" size="16" />
      <span class="d-sr-only">（承認制）</span>
    </template>
  </span>
</template>

<style scoped>
/* 長い名前は「…」で切る。鍵のマークは残す */
.place-name {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
