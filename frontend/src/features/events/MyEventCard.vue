<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import type { Post } from '@/features/posts/postsApi'
import type { ApiError } from '@/shared/api/errors'
import { isCardClick } from '@/shared/cardClick'
import CancelParticipationButton from './CancelParticipationButton.vue'
import EventCard from './EventCard.vue'
import type { EventDetail } from './eventsApi'
import { actionFor } from './eventStatus'

// 自分のイベント（S-15）の1件。イベントのカードだけを出し、直す・中止は投稿の詳細で行う。
// post は event があるもの。cancelable：取り消せる人には、ボタンも出す
const props = defineProps<{ post: Post; cancelable?: boolean }>()
const emit = defineEmits<{ canceled: [event: EventDetail]; failed: [error: ApiError] }>()

const router = useRouter()
const to = computed(() => `/posts/${props.post.id}`)
const canCancel = computed(() => {
  const { event } = props.post
  if (!props.cancelable || !event) return false
  const action = actionFor(event)
  return action === 'cancel' || action === 'cancelWaiting'
})

// キーボードでは、題名のリンクから詳細を開ける
function openDetail(event: MouseEvent) {
  if (isCardClick(event)) void router.push(to.value)
}
</script>

<template>
  <article class="my-event" data-test="my-event" @click="openDetail">
    <EventCard v-if="post.event" :post-id="post.id" :event="post.event" :book="post.book" :to="to" />
    <!-- 送っている間のボタンは押した扱いにならず、下の要素に届くので、ここで止める -->
    <CancelParticipationButton
      v-if="canCancel && post.event"
      class="cancel"
      :post-id="post.id"
      :event="post.event"
      @click.stop
      @canceled="(event) => emit('canceled', event)"
      @failed="(error) => emit('failed', error)"
    />
  </article>
</template>

<style scoped>
.my-event {
  padding: 4px 16px 12px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  cursor: pointer;
}
.my-event:hover {
  background: rgba(var(--v-theme-primary), 0.03);
}
/* ボタンの右の余白は、カードの余白（押すと移る） */
.my-event .cancel {
  width: fit-content;
  max-width: 100%;
  margin-top: 8px;
}
</style>
