<script setup lang="ts">
import { useId } from 'vue'

import type { DateTimeFields } from './eventForm'

// 日付・時・分の1組（開始・終了・締め切り）。時と分は選ぶ形で、分は5分きざみ。
// 誤りは、3つの下に1つだけ出し、日付の欄に結び付ける
defineProps<{
  label: string
  name: string // サーバーの field と同じ名前（最初の誤りの欄へ移るため）
  value: DateTimeFields
  error?: string
  disabled: boolean
}>()
const emit = defineEmits<{ change: [part: keyof DateTimeFields, value: string] }>()

const twoDigits = (n: number) => String(n).padStart(2, '0')
const TIME_PARTS = [
  { part: 'hour', unit: '時', items: Array.from({ length: 24 }, (_, n) => twoDigits(n)) },
  { part: 'minute', unit: '分', items: Array.from({ length: 12 }, (_, n) => twoDigits(n * 5)) },
] as const

const errorId = useId()
</script>

<template>
  <fieldset class="when">
    <legend>{{ label }}</legend>
    <div class="inputs">
      <v-text-field
        type="date"
        class="date"
        max="9999-12-31"
        density="comfortable"
        hide-details
        :name="name"
        :aria-label="`${label}の日付`"
        :model-value="value.date"
        :disabled="disabled"
        :error="Boolean(error)"
        v-bind="error ? { 'aria-describedby': errorId } : {}"
        @update:model-value="(date: string) => emit('change', 'date', date)"
      />
      <div class="time">
        <v-select
          v-for="time in TIME_PARTS"
          :key="time.part"
          variant="outlined"
          color="primary"
          density="comfortable"
          hide-details
          :items="time.items"
          :suffix="time.unit"
          :aria-label="`${label}の${time.unit}`"
          :model-value="value[time.part]"
          :disabled="disabled"
          :error="Boolean(error)"
          @update:model-value="(selected: string) => emit('change', time.part, selected)"
        />
      </div>
    </div>
    <p v-if="error" :id="errorId" class="error">{{ error }}</p>
  </fieldset>
</template>

<style scoped>
.when {
  margin: 0 0 12px;
  padding: 0;
  border: 0;
  min-width: 0;
}
.when legend {
  margin-bottom: 4px;
  padding: 0;
  font-size: 0.875rem;
}
/* 狭い画面では、日付の下に時・分を並べる */
.inputs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.date {
  flex: 1 1 10rem;
}
.time {
  display: flex;
  flex: 1 1 12rem;
  gap: 8px;
}
.time > * {
  flex: 1;
  min-width: 0;
}
.error {
  margin: 4px 0 0;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
}
</style>
