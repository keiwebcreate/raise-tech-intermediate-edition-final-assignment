<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'

import { emitPostEvent } from '@/features/posts/postEvents'
import { toApiError, type ApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import CancelParticipationButton, { CANCEL_CONFIRM_CLASS } from './CancelParticipationButton.vue'
import { applyToEvent, type EventDetail } from './eventsApi'
import { actionFor, canCancel } from './eventStatus'
import { afterFailure, resultUnknown } from './participationFailure'

// 投稿の詳細の「参加する」「参加を取り消す」など（event.md 4.3・4.4）。
// change：返事が来た。stale：表示が古いので読み直してほしい
const props = defineProps<{ postId: number; event: EventDetail }>()
const emit = defineEmits<{ change: [event: EventDetail]; stale: [] }>()

const snackbar = useSnackbarStore()
const action = computed(() => actionFor(props.event))
const canceling = computed(() => canCancel(props.event))

const sending = ref(false) // 申し込みの送信中
// 取り消しの送信中は、読み直しで立場が替わっても取り消しのボタンを残す。
// 外すと返事の知らせが捨てられ、申し込みも同時に送れてしまう
const cancelSending = ref(false)

const root = useTemplateRef<HTMLElement>('root')
let focusPending = false // 次に event が替わって画面に出たら、フォーカスを戻す

// ボタンが入れ替わる・なくなると、フォーカスが行き先を失う。
// ほかの所（コメントの欄など）に移っていたら、動かさない
function restoreFocus() {
  const active = document.activeElement
  const lost =
    active === document.body ||
    root.value?.contains(active) ||
    active?.closest(`.${CANCEL_CONFIRM_CLASS}`)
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

// 申し込み・取り消しの返事が来た
function changed(result: EventDetail) {
  focusPending = true
  emit('change', result)
}

// 申し込み・取り消しを断られた。文言は、送った側が出す
function failed(error: ApiError) {
  const next = afterFailure(error)
  if (next === 'remove') return emitPostEvent({ type: 'deleted', id: props.postId })
  if (next === 'reload') {
    focusPending = true
    emit('stale')
  }
}

async function apply() {
  if (sending.value) return
  sending.value = true
  try {
    const result = await applyToEvent(props.postId)
    // 参加かキャンセル待ちかは、返事で決まる（満席の表示でも、席が空いていれば参加になる）
    snackbar.show(
      result.myRole === 'waiting'
        ? `キャンセル待ちに申し込みました（${result.myWaitingNumber}番目）`
        : '参加が決まりました',
    )
    changed(result)
  } catch (error) {
    const failure = toApiError(error)
    snackbar.show(
      resultUnknown(failure)
        ? '申し込みに失敗しました。時間をおいて再度お試しください'
        : failure.message,
    )
    failed(failure)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div ref="root" class="actions" data-test="event-actions" tabindex="-1">
    <CancelParticipationButton
      v-if="canceling || cancelSending"
      :post-id="postId"
      :event="event"
      :busy="sending"
      @canceled="changed"
      @failed="failed"
      @sending="(value: boolean) => (cancelSending = value)"
    />
    <v-btn
      v-else-if="action"
      rounded="pill"
      color="primary"
      variant="flat"
      :loading="sending"
      :disabled="sending"
      data-test="event-action"
      @click="apply"
    >
      {{ action === 'apply' ? '参加する' : 'キャンセル待ちに申し込む' }}
    </v-btn>
    <p v-if="event.status === 'closed' && event.myRole === 'waiting'" class="note">
      締め切りを過ぎたため、繰り上げはありません
    </p>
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
