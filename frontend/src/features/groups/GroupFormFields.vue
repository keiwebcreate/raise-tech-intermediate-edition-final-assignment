<script setup lang="ts">
// グループの名前・説明・参加方法の欄。作る（M-06）と直す（S-13）で使う。
// <form> と送信は、使う側が持つ
import RemainingCount from '@/shared/RemainingCount.vue'
import { countCharacters, trimContent } from '@/shared/text'
import { DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, type GroupFields } from './groupForm'

defineProps<{
  errors: Record<string, string>
  locked?: boolean // 欄を触れなくする
}>()
const fields = defineModel<GroupFields>({ required: true })

const remaining = (text: string, max: number) => max - countCharacters(trimContent(text))
</script>

<template>
  <v-text-field
    v-model="fields.name"
    name="name"
    label="グループ名"
    :readonly="locked"
    :error-messages="errors.name"
    hide-details="auto"
  />
  <p class="remaining" data-test="name-remaining">
    <RemainingCount :remaining="remaining(fields.name, NAME_MAX_LENGTH)" />
  </p>
  <v-textarea
    v-model="fields.description"
    name="description"
    label="説明"
    variant="outlined"
    color="primary"
    rows="4"
    :readonly="locked"
    :error-messages="errors.description"
    hide-details="auto"
  />
  <p class="remaining" data-test="description-remaining">
    <RemainingCount :remaining="remaining(fields.description, DESCRIPTION_MAX_LENGTH)" />
  </p>
  <v-radio-group
    v-model="fields.joinPolicy"
    name="joinPolicy"
    label="参加方法"
    color="primary"
    :disabled="locked"
    :error-messages="errors.joinPolicy"
  >
    <v-radio value="open">
      <template #label>
        <span class="choice">
          誰でも入れる
          <small>ボタンを押すだけで入れます</small>
        </span>
      </template>
    </v-radio>
    <v-radio value="approval">
      <template #label>
        <span class="choice">
          承認制
          <small>あなたが承認した人だけが入れます</small>
        </span>
      </template>
    </v-radio>
  </v-radio-group>
</template>

<style scoped>
.remaining {
  margin: 4px 0 12px;
  text-align: right;
}
.choice {
  display: flex;
  flex-direction: column;
  padding: 4px 0;
}
.choice small {
  font-size: 0.8125rem;
}
</style>
