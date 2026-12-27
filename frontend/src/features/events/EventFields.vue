<script setup lang="ts">
import { computed } from 'vue'

import { countCharacters, trimContent } from '@/shared/text'
import EventDateTimeInput from './EventDateTimeInput.vue'
import {
  EVENT_TITLE_MAX_LENGTH,
  followStart,
  type DateTimeFields,
  type EventFormFields,
} from './eventForm'

// イベントの項目の入力欄（M-01。screen-design.md 4.7）。誤りは、サーバーの field と同じ名前で受ける。
// editing（直す）では、開始を変えても終了と締め切りを動かさない
const props = defineProps<{
  errors: Record<string, string>
  disabled: boolean
  editing?: boolean
}>()
const model = defineModel<EventFormFields>({ required: true })

// 自分で触った欄は、開始に合わせて勝手に変えない（空に戻しても「触った」のまま）
const touched = { endDate: false, deadline: false }

const titleCount = computed(() => countCharacters(trimContent(model.value.title)))

function update(values: Partial<EventFormFields>) {
  model.value = { ...model.value, ...values }
}

function updateDateTime(
  key: 'starts' | 'ends' | 'deadline',
  part: keyof DateTimeFields,
  value: string,
) {
  if (key === 'ends' && part === 'date') touched.endDate = true
  if (key === 'deadline') touched.deadline = true
  const next = { ...model.value, [key]: { ...model.value[key], [part]: value } }
  model.value = key === 'starts' && !props.editing ? followStart(next, touched) : next
}
</script>

<template>
  <div class="event-fields">
    <div class="title-row">
      <v-text-field
        class="field"
        label="題名"
        name="event.title"
        density="comfortable"
        hide-details="auto"
        :model-value="model.title"
        :disabled="disabled"
        :error-messages="errors['event.title']"
        @update:model-value="(title: string) => update({ title })"
      />
      <span class="count" data-test="title-count">
        {{ titleCount }}/{{ EVENT_TITLE_MAX_LENGTH }}
      </span>
    </div>

    <EventDateTimeInput
      label="開始"
      name="event.startsAt"
      :value="model.starts"
      :error="errors['event.startsAt']"
      :disabled="disabled"
      @change="(part, value) => updateDateTime('starts', part, value)"
    />
    <EventDateTimeInput
      label="終了"
      name="event.endsAt"
      :value="model.ends"
      :error="errors['event.endsAt']"
      :disabled="disabled"
      @change="(part, value) => updateDateTime('ends', part, value)"
    />

    <v-radio-group
      label="場所"
      name="event.locationType"
      inline
      hide-details="auto"
      :model-value="model.locationType"
      :disabled="disabled"
      @update:model-value="
        (locationType) => update({ locationType: locationType === 'online' ? 'online' : 'venue' })
      "
    >
      <v-radio label="会場" value="venue" />
      <v-radio label="オンライン" value="online" />
    </v-radio-group>
    <!-- 切り替えても、入れた文字は残す（送るのは選んだほうだけ） -->
    <v-text-field
      v-if="model.locationType === 'venue'"
      key="venue"
      class="field place"
      label="会場"
      name="event.venue"
      density="comfortable"
      hide-details="auto"
      :model-value="model.venue"
      :disabled="disabled"
      :error-messages="errors['event.venue']"
      @update:model-value="(venue: string) => update({ venue })"
    />
    <v-text-field
      v-else
      key="onlineUrl"
      class="field place"
      label="オンラインの URL"
      name="event.onlineUrl"
      inputmode="url"
      autocomplete="off"
      density="comfortable"
      hide-details="auto"
      :model-value="model.onlineUrl"
      :disabled="disabled"
      :error-messages="errors['event.onlineUrl']"
      @update:model-value="(onlineUrl: string) => update({ onlineUrl })"
    />

    <v-text-field
      class="field capacity"
      label="定員"
      name="event.capacity"
      type="text"
      inputmode="numeric"
      suffix="人"
      density="comfortable"
      hide-details="auto"
      :model-value="model.capacity"
      :disabled="disabled"
      :error-messages="errors['event.capacity']"
      @update:model-value="(capacity: string) => update({ capacity })"
    />

    <EventDateTimeInput
      label="締め切り"
      name="event.deadlineAt"
      :value="model.deadline"
      :error="errors['event.deadlineAt']"
      :disabled="disabled"
      @change="(part, value) => updateDateTime('deadline', part, value)"
    />
  </div>
</template>

<style scoped>
.event-fields {
  margin: 8px 0 4px;
}
.field {
  min-width: 0;
}
.title-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 12px;
}
/* 欄の高さの中ほどにそろえる（下に誤りが出ても動かない） */
.count {
  flex: none;
  padding-top: 14px;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.place {
  margin-bottom: 12px;
}
/* 短い欄でよいが、下の誤りの文が1行に入る幅にする */
.capacity {
  max-width: 20rem;
  margin-bottom: 12px;
}
</style>
