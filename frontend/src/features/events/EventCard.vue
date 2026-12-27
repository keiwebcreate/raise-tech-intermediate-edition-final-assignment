<script setup lang="ts">
import { mdiCalendarOutline, mdiClockOutline, mdiLinkVariant, mdiMapMarkerOutline } from '@mdi/js'
import { computed } from 'vue'

import BookLink from '@/features/books/BookLink.vue'
import type { Book } from '@/features/books/booksApi'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { formatDeadline, formatEventPeriod } from '@/shared/date'
import EventActions from './EventActions.vue'
import type { EventDetail, EventSummary } from './eventsApi'
import { countText, roleText, statusText } from './eventStatus'

// 投稿の中のイベントのカード（event.md 4.2）。detail は投稿の詳細（S-04）の形
const props = defineProps<{
  postId: number
  event: EventSummary | EventDetail
  book: Book | null
  detail?: boolean
}>()
const emit = defineEmits<{ 'event-change': [event: EventDetail]; 'event-stale': [] }>()

// URL・参加者・申し込みのボタンは詳細だけ。一覧では、URL が入っていても出さない
const detailEvent = computed(() =>
  props.detail && 'participantsPreview' in props.event ? props.event : null,
)
const place = computed(() =>
  props.event.locationType === 'venue' ? props.event.venue : 'オンライン',
)
const role = computed(() => roleText(props.event))
// 左の線と状態の文字の色（状態は、文字でも分かる）
const tone = computed(() => {
  const { status } = props.event
  return status === 'open' || status === 'full' ? status : 'stop'
})
</script>

<template>
  <div class="event" :class="tone" data-test="event-card">
    <p class="title" data-test="event-title">{{ event.title }}</p>
    <p class="line">
      <v-icon :icon="mdiCalendarOutline" size="small" />
      <span data-test="event-period">{{ formatEventPeriod(event.startsAt, event.endsAt) }}</span>
    </p>
    <p class="line">
      <v-icon :icon="mdiMapMarkerOutline" size="small" />
      <span data-test="event-place">{{ place }}</span>
    </p>
    <p v-if="detailEvent?.onlineUrl" class="line">
      <v-icon :icon="mdiLinkVariant" size="small" />
      <span>
        <!-- サーバーでも確かめているが、念のため https:// だけをリンクにする -->
        <a
          v-if="detailEvent.onlineUrl.startsWith('https://')"
          :href="detailEvent.onlineUrl"
          target="_blank"
          rel="noopener noreferrer"
          data-test="event-url"
          >{{ detailEvent.onlineUrl }}</a
        >
        <span v-else data-test="event-url">{{ detailEvent.onlineUrl }}</span>
        <small class="muted">（参加者だけに表示）</small>
      </span>
    </p>
    <p v-if="detail" class="line">
      <v-icon :icon="mdiClockOutline" size="small" />
      <span data-test="event-deadline">
        締め切り {{ formatDeadline(event.deadlineAt, event.startsAt) }}
      </span>
    </p>

    <BookLink v-if="book" :book="book" />

    <div class="state">
      <p class="status" :class="{ apart: event.status !== 'open' }">
        <strong data-test="event-status">{{ statusText(event) }}</strong>
        <span data-test="event-count">{{ countText(event) }}</span>
      </p>
      <ul
        v-if="detailEvent && detailEvent.participantsPreview.length > 0"
        class="faces"
        aria-label="参加者"
        data-test="event-participants"
      >
        <li v-for="person in detailEvent.participantsPreview" :key="person.id">
          <span role="img" :aria-label="person.displayName" :title="person.displayName">
            <UserAvatar :icon-url="person.iconUrl" :size="24" />
          </span>
        </li>
      </ul>
    </div>
    <p v-if="role" class="role" data-test="event-role">{{ role }}</p>

    <EventActions
      v-if="detailEvent"
      :post-id="postId"
      :event="detailEvent"
      @change="(changed) => emit('event-change', changed)"
      @stale="emit('event-stale')"
    />
  </div>
</template>

<style scoped>
.event {
  --tone: #6b7280; /* 中止・終了など（docs/mockups/mockup.css と同じ色） */
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-left: 4px solid var(--tone);
  border-radius: 10px;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.event.open {
  --tone: #2f7d5b;
}
.event.full {
  --tone: #9a6a00;
}
.event p {
  margin: 0;
}
.event .title {
  margin-bottom: 4px;
  font-size: 1rem;
  font-weight: 700;
}
.line {
  display: flex;
  gap: 8px;
}
.line > :last-child {
  min-width: 0;
}
.line .v-icon {
  flex: none;
  margin-top: 2px;
  opacity: var(--v-medium-emphasis-opacity);
}
.muted {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  margin-top: 8px;
}
/* 狭い画面では、人数をひとまとまりで次の行に送る（「参」と「加」の間で折らない） */
.status {
  display: flex;
  flex-wrap: wrap;
  color: var(--tone);
  font-weight: 700;
}
.status.apart {
  column-gap: 8px;
}
.faces {
  display: flex;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.event .role {
  display: inline-block;
  margin-top: 6px;
  padding: 1px 10px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 999px;
  font-size: 0.75rem;
}
</style>
