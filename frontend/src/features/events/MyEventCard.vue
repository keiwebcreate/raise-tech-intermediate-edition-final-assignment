<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import type { Post } from '@/features/posts/postsApi'
import type { ApiError } from '@/shared/api/errors'
import { isCardClick } from '@/shared/cardClick'
import CancelParticipationButton from './CancelParticipationButton.vue'
import EventCard from './EventCard.vue'
import type { EventDetail } from './eventsApi'
import { canCancel } from './eventStatus'

// 自分のイベント（S-15）の1件。イベントのカードだけを出し、直す・中止は投稿の詳細で行う。
// post は event があるもの。cancelable：取り消せる人には、ボタンも出す。
// 自分が開いたものには「複製」を出し、押されたことを知らせる。copying：複製の元を読んでいる
const props = defineProps<{ post: Post; cancelable?: boolean; copying?: boolean }>()
const emit = defineEmits<{
  canceled: [event: EventDetail]
  failed: [error: ApiError]
  copy: []
}>()

const router = useRouter()
const to = computed(() => `/posts/${props.post.id}`)
const showCancel = computed(() => {
  const { event } = props.post
  return props.cancelable && !!event && canCancel(event)
})

// キーボードでは、題名のリンクから詳細を開ける
function openDetail(event: MouseEvent) {
  if (isCardClick(event)) void router.push(to.value)
}
</script>

<template>
  <article class="my-event" data-test="my-event" @click="openDetail">
    <EventCard
      v-if="post.event"
      :post-id="post.id"
      :event="post.event"
      :book="post.book"
      :to="to"
    />
    <!-- 送っている間のボタンは押した扱いにならず、下の要素に届くので、ここで止める -->
    <CancelParticipationButton
      v-if="showCancel && post.event"
      class="cancel"
      :post-id="post.id"
      :event="post.event"
      @click.stop
      @canceled="(event) => emit('canceled', event)"
      @failed="(error) => emit('failed', error)"
    />
    <!-- 読み込み中のボタンも下の要素にクリックが届くので、囲みで止める。
         disabled にすると、フォーカスを失う -->
    <div v-if="post.event?.myRole === 'host'" class="copy" @click.stop>
      <v-btn
        :id="`copy-event-${post.id}`"
        rounded="pill"
        variant="outlined"
        color="primary"
        :loading="copying"
        :aria-label="`複製（${post.event.title}）`"
        data-test="copy-event"
        @click="emit('copy')"
      >
        複製
      </v-btn>
    </div>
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
.my-event .cancel,
.my-event .copy {
  width: fit-content;
  max-width: 100%;
  margin-top: 8px;
}
</style>
