<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'

import { emitPostEvent } from '@/features/posts/postEvents'
import { toApiError, type ApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { applyToEvent, cancelParticipation, type EventDetail } from './eventsApi'
import { actionFor, cancelMessage, type EventAction } from './eventStatus'

// 投稿の詳細の「参加する」「参加を取り消す」など（event.md 4.3・4.4）。
// change：返事が来た。stale：表示が古いので読み直してほしい
const props = defineProps<{ postId: number; event: EventDetail }>()
const emit = defineEmits<{ change: [event: EventDetail]; stale: [] }>()

const LABELS: Record<EventAction, string> = {
  apply: '参加する',
  waitlist: 'キャンセル待ちに申し込む',
  cancel: '参加を取り消す',
  cancelWaiting: 'キャンセル待ちを取り消す',
}

const snackbar = useSnackbarStore()
const action = computed(() => actionFor(props.event))
const canceling = computed(() => action.value === 'cancel' || action.value === 'cancelWaiting')

const sending = ref(false)
const confirming = ref(false)
// 確認の文と、取り消せたときの文言。開いたときに決める（開いている間に変わらないように）
const confirmation = ref({ message: '', done: '' })

const root = useTemplateRef<HTMLElement>('root')
// ダイアログは body の下に出るので、中にフォーカスがあるかはクラスで見分ける
const confirmClass = `event-confirm-${useId()}`
let focusPending = false // 次に event が替わって画面に出たら、フォーカスを戻す

// ボタンが入れ替わる・なくなると、フォーカスが行き先を失う。
// ほかの所（コメントの欄など）に移っていたら、動かさない
function restoreFocus() {
  const active = document.activeElement
  const lost =
    active === document.body ||
    root.value?.contains(active) ||
    active?.closest(`.${confirmClass}`)
  if (!lost) return
  const target = root.value?.querySelector('button') ?? root.value
  target?.focus({ preventScroll: true })
}

watch(
  () => props.event,
  () => {
    if (!focusPending) return
    focusPending = false
    restoreFocus()
  },
  { flush: 'post' },
)

function press() {
  if (!canceling.value) return void apply()
  confirmation.value = {
    message: cancelMessage(props.event, new Date()),
    done:
      action.value === 'cancel' ? '参加を取り消しました' : 'キャンセル待ちを取り消しました',
  }
  confirming.value = true
}

// 「戻る」などで自分で閉じた。開くボタンを Vuetify に渡していないので、フォーカスは自分で戻す
async function onClose() {
  confirming.value = false
  await nextTick()
  restoreFocus()
}

const apply = () =>
  send(
    () => applyToEvent(props.postId),
    // 参加かキャンセル待ちかは、返事で決まる（満席の表示でも、席が空いていれば参加になる）
    ({ myRole, myWaitingNumber }) =>
      myRole === 'waiting'
        ? `キャンセル待ちに申し込みました（${myWaitingNumber}番目）`
        : '参加が決まりました',
    '申し込みに失敗しました。時間をおいて再度お試しください',
  )

const cancel = () => {
  const { done } = confirmation.value
  return send(
    () => cancelParticipation(props.postId),
    () => done,
    '取り消しに失敗しました。時間をおいて再度お試しください',
  )
}

async function send(
  request: () => Promise<EventDetail>,
  succeeded: (result: EventDetail) => string,
  failedMessage: string,
) {
  if (sending.value) return
  sending.value = true
  try {
    const result = await request()
    snackbar.show(succeeded(result))
    focusPending = true
    emit('change', result)
  } catch (error) {
    fail(toApiError(error), failedMessage)
  } finally {
    sending.value = false
    confirming.value = false
  }
}

function fail({ status, code, message }: ApiError, failedMessage: string) {
  // 返事が届かない・サーバーの中の失敗では、実は申し込めていることがある
  const unknown = status === null || status >= 500
  snackbar.show(unknown ? failedMessage : message)
  // 読み直すと新しい人の Cookie で送られ、前の人の画面にほかの人の情報が入るので、何もしない
  if (code === 'USER_CHANGED') return
  if (code === 'POST_NOT_FOUND') return emitPostEvent({ type: 'deleted', id: props.postId })
  if (unknown || status === 409 || status === 422) {
    focusPending = true
    emit('stale')
  }
}
</script>

<template>
  <div ref="root" class="actions" data-test="event-actions" tabindex="-1">
    <v-btn
      v-if="action"
      rounded="pill"
      :color="canceling ? 'error' : 'primary'"
      :variant="canceling ? 'outlined' : 'flat'"
      :loading="sending"
      :disabled="sending"
      data-test="event-action"
      @click="press"
    >
      {{ LABELS[action] }}
    </v-btn>
    <p v-if="event.status === 'closed' && event.myRole === 'waiting'" class="note">
      締め切りを過ぎたため、繰り上げはありません
    </p>

    <ConfirmDialog
      :model-value="confirming"
      :message="confirmation.message"
      confirm-label="取り消す"
      cancel-label="戻る"
      danger
      :loading="sending"
      :content-class="confirmClass"
      @update:model-value="(open: boolean) => !open && onClose()"
      @confirm="cancel"
    />
  </div>
</template>

<style scoped>
.actions {
  margin-top: 8px;
}
/* 長い文字のボタンは、320px の画面では2行にする */
.actions .v-btn {
  max-width: 100%;
}
.note {
  margin: 4px 0 0;
}
</style>
