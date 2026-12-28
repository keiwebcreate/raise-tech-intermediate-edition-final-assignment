<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { shallowRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { useFollowStore } from '@/features/follows/followStore'
import UserListItem from '@/features/follows/UserListItem.vue'
import { toApiError, type ApiError } from '@/shared/api/errors'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { isSameTabLinkClick } from '@/shared/links'
import { fetchParticipants, type EventParticipants } from './eventsApi'

// 参加者の一覧のモーダル（M-05。event.md 4.9）。開け閉めは UserListDialog.vue と同じ
const props = defineProps<{ postId: number }>()
const open = defineModel<boolean>({ required: true })

const follows = useFollowStore()
const auth = useAuthStore()
const { isMobile } = useScreenWidth()

const result = shallowRef<EventParticipants | null>(null)
const error = shallowRef<ApiError | null>(null)
let generation = 0 // 閉じた・開き直した・人が替わったあとに届いた返事は使わない

async function load() {
  generation += 1
  const current = generation
  result.value = null
  error.value = null
  const mark = follows.mark()
  try {
    const found = await fetchParticipants(props.postId)
    if (current !== generation) return
    const waiting = found.waiting?.map((entry) => entry.user) ?? []
    follows.learn([found.host, ...found.participants, ...waiting], mark)
    result.value = found
  } catch (failure) {
    if (current === generation) error.value = toApiError(failure)
  }
}

// 開くたびに読み直す
watch(open, (value) => {
  if (value) void load()
  else generation += 1
})

// 別の人に替わったら、待っている返事を捨てて閉じる（前の人に向けた返事を出さない）
watch(
  () => auth.user?.id,
  () => {
    generation += 1
    open.value = false
  },
  { flush: 'sync' },
)

// 名前・アイコンを押したら、閉じてから移る
function closeOnLink(event: MouseEvent) {
  if (isSameTabLinkClick(event)) open.value = false
}
</script>

<template>
  <v-dialog
    v-model="open"
    :fullscreen="isMobile"
    max-width="500"
    scrollable
    aria-label="参加者の一覧"
  >
    <v-card v-if="open">
      <div class="head">
        <h2 class="heading">参加者の一覧</h2>
        <v-btn
          :icon="mdiClose"
          variant="text"
          aria-label="閉じる"
          data-test="close-participants"
          @click="open = false"
        />
      </div>
      <v-card-text class="pa-0" @click="closeOnLink">
        <div v-if="error" class="text-center pa-8">
          <!-- 見つからない（消された投稿）は、読み直しても同じなので、ボタンを出さない -->
          <p v-if="error.status === 404" role="alert">{{ error.message }}</p>
          <template v-else>
            <p role="alert" class="mb-4">読み込みに失敗しました</p>
            <v-btn color="primary" data-test="reload-participants" @click="load">
              もう一度読み込む
            </v-btn>
          </template>
        </div>
        <v-skeleton-loader v-else-if="!result" type="list-item-avatar-two-line@3" />
        <template v-else>
          <section data-test="participants-host">
            <h3 class="group">開催者</h3>
            <UserListItem :user="result.host" />
          </section>

          <section data-test="participants-list">
            <h3 class="group">参加者（{{ result.participants.length }}人）</h3>
            <p v-if="result.participants.length === 0" class="empty">まだ参加者はいません</p>
            <ul v-else class="people">
              <li v-for="person in result.participants" :key="person.id">
                <UserListItem :user="person" />
              </li>
            </ul>
          </section>

          <!-- waiting は開催者への返事にだけある。ほかの人には人数だけ -->
          <section v-if="result.waitingCount > 0" data-test="participants-waiting">
            <h3 class="group">キャンセル待ち（{{ result.waitingCount }}人）</h3>
            <template v-if="result.waiting">
              <ol class="people">
                <li v-for="entry in result.waiting" :key="entry.user.id">
                  <p class="number">{{ entry.number }}番目</p>
                  <UserListItem :user="entry.user" />
                </li>
              </ol>
              <p v-if="result.waitingCount > result.waiting.length" class="empty">
                ほか{{ result.waitingCount - result.waiting.length }}人
              </p>
            </template>
          </section>
        </template>
      </v-card-text>
    </v-card>
  </v-dialog>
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
/* 見出しは、人の行と区切れるように薄い地にする */
.group {
  margin: 0;
  padding: 6px 16px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  font-size: 0.875rem;
}
.people {
  margin: 0;
  padding: 0;
  list-style: none;
}
.number {
  margin: 0;
  padding: 8px 16px 0;
  font-size: 0.8125rem;
  font-weight: 700;
}
/* 順番の下の人は、順番の近くに出す */
.number + :deep(.user) {
  padding-top: 4px;
}
.empty {
  margin: 0;
  padding: 12px 16px;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.875rem;
}
</style>
