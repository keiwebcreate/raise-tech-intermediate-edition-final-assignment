<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue'

// 確認ダイアログ（M-03）。消すなどの操作の前に出す
const props = defineProps<{
  message: string
  confirmLabel: string
  cancelLabel?: string // 初めは「キャンセル」
  danger?: boolean // 消す操作は赤
  loading?: boolean
  confirmDelayMs?: number // 開いてからこの時間は実行を押せない（連打の誤タップ防止）。初めは 0
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ confirm: [] }>()

const waiting = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

watch(
  open,
  (isOpen) => {
    clearTimeout(timer)
    // 閉じる動きの途中で押せる形に変わらないように、閉じたときは waiting を戻さない
    if (!isOpen) return
    const delay = props.confirmDelayMs ?? 0
    waiting.value = delay > 0
    if (waiting.value) timer = setTimeout(() => (waiting.value = false), delay)
  },
  { immediate: true },
)
onScopeDispose(() => clearTimeout(timer))

// 押せない見た目にするだけでなく、ここでも止める
function onConfirm() {
  if (waiting.value) return
  emit('confirm')
}
</script>

<template>
  <v-dialog v-model="open" max-width="400" :persistent="loading" aria-label="確認">
    <v-card>
      <v-card-text class="pt-6">{{ message }}</v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn :disabled="loading" data-test="cancel" @click="open = false">
          {{ cancelLabel ?? 'キャンセル' }}
        </v-btn>
        <v-btn
          :color="danger ? 'error' : 'primary'"
          variant="flat"
          :loading="loading"
          :disabled="loading || waiting"
          data-test="confirm"
          @click="onConfirm"
        >
          {{ confirmLabel }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
