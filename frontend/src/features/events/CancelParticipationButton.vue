<script lang="ts">
// 確認ダイアログは body の下に出るので、使う側が「中にフォーカスがある」と見分けるためのクラス
export const CANCEL_CONFIRM_CLASS = 'cancel-participation-confirm'
</script>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'

import { toApiError, type ApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { cancelParticipation, type EventDetail, type EventSummary } from './eventsApi'
import { cancelMessage } from './eventStatus'
import { resultUnknown } from './participationFailure'

// 「参加を取り消す」のボタンと確認（event.md 4.4）。出すかどうかは、使う側が決める。
// 確認と結果の文はここで出し、読み直し・一覧から外すなどは使う側がする。
// busy は、使う側がほかの送信をしている間。sending は、こちらの送信の始まりと終わり
const props = defineProps<{ postId: number; event: EventSummary; busy?: boolean }>()
const emit = defineEmits<{
  canceled: [event: EventDetail]
  failed: [error: ApiError]
  sending: [value: boolean]
}>()

const snackbar = useSnackbarStore()
const label = computed(() =>
  props.event.myRole === 'waiting' ? 'キャンセル待ちを取り消す' : '参加を取り消す',
)

const sending = ref(false)
const confirming = ref(false)
// 確認の文と、取り消せたときの文言。開いたときに決める（開いている間に変わらないように）
const confirmation = ref({ message: '', done: '' })

const root = useTemplateRef<HTMLElement>('root')

function open() {
  confirmation.value = {
    message: cancelMessage(props.event, new Date()),
    done:
      props.event.myRole === 'waiting' ? 'キャンセル待ちを取り消しました' : '参加を取り消しました',
  }
  confirming.value = true
}

// 「戻る」などで自分で閉じた。開くボタンを Vuetify に渡していないので、フォーカスは自分で戻す
async function onClose() {
  confirming.value = false
  await nextTick()
  const active = document.activeElement
  if (active !== document.body && !active?.closest(`.${CANCEL_CONFIRM_CLASS}`)) return
  root.value?.querySelector('button')?.focus({ preventScroll: true })
}

async function cancel() {
  if (sending.value) return
  sending.value = true
  emit('sending', true)
  const { done } = confirmation.value
  try {
    const result = await cancelParticipation(props.postId)
    snackbar.show(done)
    emit('canceled', result)
  } catch (error) {
    const failure = toApiError(error)
    snackbar.show(
      resultUnknown(failure)
        ? '取り消しに失敗しました。時間をおいて再度お試しください'
        : failure.message,
    )
    emit('failed', failure)
  } finally {
    sending.value = false
    confirming.value = false
    emit('sending', false)
  }
}
</script>

<template>
  <div ref="root" class="cancel-participation">
    <v-btn
      rounded="pill"
      color="error"
      variant="outlined"
      :loading="sending || busy"
      :disabled="sending || busy"
      data-test="event-action"
      @click="open"
    >
      {{ label }}
    </v-btn>

    <ConfirmDialog
      :model-value="confirming"
      :message="confirmation.message"
      confirm-label="取り消す"
      cancel-label="戻る"
      danger
      :loading="sending"
      :content-class="CANCEL_CONFIRM_CLASS"
      @update:model-value="(value: boolean) => !value && onClose()"
      @confirm="cancel"
    />
  </div>
</template>

<style scoped>
/* 長い文字のボタンは、320px の画面では2行にする */
.cancel-participation .v-btn {
  max-width: 100%;
}
</style>
