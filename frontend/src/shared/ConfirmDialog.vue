<script setup lang="ts">
// 確認ダイアログ（M-03）。消すなどの操作の前に出す
defineProps<{
  message: string
  confirmLabel: string
  cancelLabel?: string // 初めは「キャンセル」
  danger?: boolean // 消す操作は赤
  loading?: boolean
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ confirm: [] }>()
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
          :disabled="loading"
          data-test="confirm"
          @click="emit('confirm')"
        >
          {{ confirmLabel }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
