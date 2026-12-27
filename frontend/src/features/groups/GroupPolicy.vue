<script setup lang="ts">
import { mdiLockOutline } from '@mdi/js'

import type { JoinPolicy } from './groupsApi'

// 参加方法の印。承認制は鍵を付ける
defineProps<{ policy: JoinPolicy }>()
</script>

<template>
  <span class="policy">
    <v-icon v-if="policy === 'approval'" :icon="mdiLockOutline" size="16" />
    {{ policy === 'approval' ? '承認制' : '誰でも入れる' }}
  </span>
</template>

<style scoped>
.policy {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
}
</style>
