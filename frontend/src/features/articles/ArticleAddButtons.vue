<script setup lang="ts">
import { BLOCK_LABELS, type BlockType } from './articleForm'

// ブロックを足す5つのボタン（下と、ブロックの間の「＋」を押した所）。
// full はブロックが100個、imagesFull は画像が10枚。押せない理由は下に出す
defineProps<{ full: boolean; imagesFull: boolean; disabled: boolean; pickDisabled: boolean }>()
const emit = defineEmits<{ add: [type: BlockType] }>()

const TYPES: BlockType[] = ['heading', 'paragraph', 'quote', 'list', 'image']
</script>

<template>
  <div class="add">
    <div class="buttons">
      <v-btn
        v-for="type in TYPES"
        :key="type"
        variant="outlined"
        color="primary"
        size="small"
        :data-test="`add-${type}`"
        :disabled="disabled || full || (type === 'image' && (imagesFull || pickDisabled))"
        @click="emit('add', type)"
      >
        ＋ {{ BLOCK_LABELS[type] }}
      </v-btn>
    </div>
    <p v-if="full" class="reason">ブロックは100個までです</p>
    <p v-else-if="imagesFull" class="reason">記事の中の画像は10枚までです</p>
  </div>
</template>

<style scoped>
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.reason {
  margin: 4px 0 0;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
  text-align: center;
}
</style>
