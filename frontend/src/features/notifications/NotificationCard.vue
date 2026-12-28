<script setup lang="ts">
import { mdiCalendar } from '@mdi/js'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

import GroupMark from '@/features/groups/GroupMark.vue'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { isCardClick } from '@/shared/cardClick'
import { formatExact, formatRelative } from '@/shared/date'
import type { NotificationItem } from './notificationsApi'
import { notificationView } from './notificationView'

// 通知1件（screen-design.md の S-14）。unread は色を付けるかで、呼ぶ側が決める
const props = defineProps<{ item: NotificationItem; unread: boolean }>()

const view = computed(() => notificationView(props.item))
const router = useRouter()

// 文のリンクは1件の全体に広げてある。日時は、乗せて正確な日時が読めるようにリンクの上に出すので、
// 日時を押したときは、ここで移る
function open(event: MouseEvent) {
  if (view.value.to && isCardClick(event)) void router.push(view.value.to)
}
</script>

<template>
  <article class="notification" :class="{ unread, clickable: view.to }" @click="open">
    <UserAvatar
      v-if="view.mark === 'person'"
      class="avatar"
      :icon-url="item.actor?.iconUrl ?? null"
      :size="40"
    />
    <GroupMark v-else-if="view.mark === 'group'" :name="item.subjectText ?? ''" :size="40" />
    <span v-else class="event-mark" aria-hidden="true">
      <v-icon :icon="mdiCalendar" size="22" />
    </span>

    <div class="body">
      <span v-if="unread" class="d-sr-only">未読</span>
      <p class="text">
        <RouterLink v-if="view.to" :to="view.to" class="link" data-test="notification-link">
          {{ view.text }}
        </RouterLink>
        <template v-else>{{ view.text }}</template>
      </p>
      <p v-if="item.excerpt !== null" class="excerpt muted">{{ item.excerpt }}</p>
      <time class="time muted" :datetime="item.createdAt" :title="formatExact(item.createdAt)">
        {{ formatRelative(item.createdAt) }}
      </time>
    </div>

    <span v-if="unread" class="dot" data-test="unread-mark" aria-hidden="true" />
  </article>
</template>

<style scoped>
.notification {
  position: relative;
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.unread {
  background: rgba(var(--v-theme-primary), 0.08);
}
/* 色の変化とカーソルは、押せるものだけ。未読の色は、乗せても消さない */
.clickable {
  cursor: pointer;
}
.clickable:hover {
  background: rgba(var(--v-theme-primary), 0.04);
}
.unread.clickable:hover {
  background: rgba(var(--v-theme-primary), 0.12);
}
.avatar,
.event-mark {
  flex: none;
}
.event-mark {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}
.body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.text {
  margin: 0;
}
.link {
  color: inherit;
  text-decoration: none;
}
.link::after {
  position: absolute;
  content: '';
  inset: 0;
}
.excerpt {
  margin: 2px 0 0;
  font-size: 0.875rem;
}
.time {
  position: relative;
  z-index: 1;
  display: block;
  width: fit-content;
  font-size: 0.8125rem;
}
.muted {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.dot {
  flex: none;
  width: 10px;
  height: 10px;
  margin-top: 7px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
}
</style>
