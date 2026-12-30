<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { emptyGroupFields, toGroupInput, validateGroup } from './groupForm'
import GroupFormFields from './GroupFormFields.vue'
import { createGroup } from './groupsApi'

// グループを作る（M-06）。スマホは全画面
const open = defineModel<boolean>({ required: true })

// 返事が届かなくても、できていることがある。そのまま押し直すと同じグループが2つできるので、先に確かめてもらう
const NO_REPLY_MESSAGE =
  '通信に失敗しました。グループはできていることがあります。「参加中」を確かめてから、もう一度お試しください'

const router = useRouter()
const { isMobile } = useScreenWidth()
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: SAVE_FAILED_MESSAGE,
})

const fields = ref(emptyGroupFields())
const changed = computed(() => JSON.stringify(fields.value) !== JSON.stringify(emptyGroupFields()))
const confirmingDiscard = ref(false)

// 開くボタンを Vuetify に渡していないので、閉じたあとのフォーカスは自分で戻す
let returnTo: HTMLElement | null = null

watch(open, async (value) => {
  if (value) {
    returnTo = document.activeElement as HTMLElement | null
    fields.value = emptyGroupFields()
    errors.value = {}
    message.value = ''
    return
  }
  await nextTick()
  returnTo?.focus({ preventScroll: true })
})

// 返事を待つ間にほかの画面へ移ったら、作ったグループへは移らない
let left = false
onUnmounted(() => (left = true))

function requestClose() {
  if (submitting.value) return
  if (changed.value) confirmingDiscard.value = true
  else open.value = false
}

function discard() {
  confirmingDiscard.value = false
  open.value = false
}

function onSubmit() {
  return submit(
    validateGroup(fields.value),
    async () => {
      const created = await createGroup(toGroupInput(fields.value))
      if (left) return
      open.value = false
      await router.push(`/groups/${created.id}`)
    },
    (status) => {
      if (status === null) message.value = NO_REPLY_MESSAGE
    },
  )
}
</script>

<template>
  <v-dialog
    :model-value="open"
    :fullscreen="isMobile"
    max-width="520"
    scrollable
    aria-label="グループを作る"
    @update:model-value="(value) => !value && requestClose()"
  >
    <v-card v-if="open">
      <div class="head">
        <h2 class="heading">グループを作る</h2>
        <v-btn
          :icon="mdiClose"
          variant="text"
          aria-label="閉じる"
          data-test="close-create"
          @click="requestClose"
        />
      </div>
      <v-card-text>
        <v-alert v-if="message" type="error" variant="tonal" class="mb-4">{{ message }}</v-alert>
        <form
          ref="form"
          novalidate
          @submit.prevent="onSubmit"
          @keydown.enter="ignoreComposingEnter"
        >
          <GroupFormFields v-model="fields" :errors="errors" />
          <v-btn
            type="submit"
            color="primary"
            size="large"
            block
            :loading="submitting"
            :disabled="submitting"
          >
            作る
          </v-btn>
        </form>
      </v-card-text>
    </v-card>
  </v-dialog>

  <ConfirmDialog
    v-model="confirmingDiscard"
    message="編集内容を破棄しますか？"
    confirm-label="破棄する"
    danger
    @confirm="discard"
  />
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 0 16px;
}
.heading {
  margin: 0;
  font-size: 1rem;
}
</style>
