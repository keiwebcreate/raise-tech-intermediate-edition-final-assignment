<script setup lang="ts">
import { mdiReply } from '@mdi/js'
import { computed } from 'vue'

import FollowButton from '@/features/follows/FollowButton.vue'
import LikeControls from '@/features/likes/LikeControls.vue'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { formatExact, formatRelative } from '@/shared/date'
import { useCommentLikeStore } from './commentLikeStore'
import { fetchCommentLikes, type Comment } from './commentsApi'

// コメント・返信の1件（comment.md 4.2）。消すかどうかを確かめるのと、返信の入力欄は、並べる側
const props = defineProps<{ comment: Comment }>()
const emit = defineEmits<{ remove: [button: HTMLElement]; reply: [button: HTMLElement] }>()

// 「返信先」は、返信への返信にだけ出す（コメントへの返信は、すぐ上のものと分かる）
const replyTo = computed(() =>
  props.comment.parentCommentId === props.comment.rootCommentId ? null : props.comment.replyTo,
)

const likes = useCommentLikeStore()
const liked = computed(() => likes.isLiked(props.comment))
const count = computed(() => likes.likeCount(props.comment))
const profile = computed(() => `/users/${props.comment.author.username}`)

function askRemove(event: Event) {
  emit('remove', event.currentTarget as HTMLElement)
}

function reply(event: Event) {
  emit('reply', event.currentTarget as HTMLElement)
}
</script>

<template>
  <!-- article は使わない（E2E が投稿を article で探すので、混ざる） -->
  <div
    class="comment"
    role="group"
    :aria-label="`@${comment.author.username} のコメント`"
    data-test="comment"
  >
    <RouterLink :to="profile" class="avatar" tabindex="-1" aria-hidden="true">
      <UserAvatar :icon-url="comment.author.iconUrl" :size="32" />
    </RouterLink>

    <div class="body">
      <div class="head">
        <div class="by">
          <RouterLink :to="profile" class="name">{{ comment.author.displayName }}</RouterLink>
          <RouterLink :to="profile" class="muted username">
            @{{ comment.author.username }}
          </RouterLink>
          <span class="muted" :title="formatExact(comment.createdAt)">
            <time :datetime="comment.createdAt">{{ formatRelative(comment.createdAt) }}</time>
          </span>
        </div>

        <v-btn
          v-if="comment.canDelete"
          class="remove"
          variant="text"
          size="small"
          density="comfortable"
          data-test="delete-comment"
          @click="askRemove"
        >
          削除
        </v-btn>
        <FollowButton v-else :user="comment.author" />
      </div>

      <p v-if="replyTo" class="reply-to muted">返信先：@{{ replyTo.username }}</p>
      <p class="content" data-test="comment-content">{{ comment.content }}</p>

      <div class="actions">
        <v-btn
          class="reply"
          variant="text"
          size="small"
          density="comfortable"
          :prepend-icon="mdiReply"
          data-test="reply-button"
          @click="reply"
        >
          {{ comment.replyCount > 0 ? `返信 ${comment.replyCount}` : '返信' }}
        </v-btn>
        <LikeControls
          :liked="liked"
          :count="count"
          :fetch-likers="(cursor) => fetchCommentLikes(comment.id, cursor)"
          @toggle="likes.toggle(comment)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.comment {
  display: flex;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.avatar {
  flex: none;
  align-self: flex-start;
  color: inherit;
}
.body {
  flex: 1;
  min-width: 0;
}
.head {
  display: flex;
  flex-wrap: wrap; /* せまいときは、フォローのボタンを次の行に送る（名前を縦長にしない） */
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.by {
  flex: 1 1 6em;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
  min-width: 0;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.head > :deep(.v-btn) {
  margin-left: auto; /* 次の行に送られても、右に寄せる */
}
.name {
  color: inherit;
  font-weight: 700;
  text-decoration: none;
}
.username {
  text-decoration: none;
}
.name:hover,
.username:hover {
  text-decoration: underline;
}
.muted {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.remove {
  flex: none;
  min-height: 24px; /* 押せる広さ */
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.reply-to {
  margin: 2px 0 0;
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}
.content {
  margin: 2px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0 -4px -8px; /* 返信の絵を、本文の左の端にそろえる */
}
.reply {
  min-width: 0;
  min-height: 24px; /* 押せる広さ */
  padding: 0 8px;
  letter-spacing: normal;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
