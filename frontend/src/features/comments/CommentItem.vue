<script setup lang="ts">
import { mdiAccountCircle } from '@mdi/js'
import { computed } from 'vue'

import FollowButton from '@/features/follows/FollowButton.vue'
import LikeControls from '@/features/likes/LikeControls.vue'
import { formatExact, formatRelative } from '@/shared/date'
import { useCommentLikeStore } from './commentLikeStore'
import { fetchCommentLikes, type Comment } from './commentsApi'

// コメント1件（comment.md 4.2）。消すかどうかを確かめるのは、並べる側
const props = defineProps<{ comment: Comment }>()
const emit = defineEmits<{ remove: [button: HTMLElement] }>()

const likes = useCommentLikeStore()
const liked = computed(() => likes.isLiked(props.comment))
const count = computed(() => likes.likeCount(props.comment))
const profile = computed(() => `/users/${props.comment.author.username}`)

function askRemove(event: Event) {
  emit('remove', event.currentTarget as HTMLElement)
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
      <v-avatar size="32">
        <v-img v-if="comment.author.iconUrl" :src="comment.author.iconUrl" alt="" />
        <v-icon v-else :icon="mdiAccountCircle" size="32" />
      </v-avatar>
    </RouterLink>

    <div class="body">
      <div class="head">
        <div class="by">
          <RouterLink :to="profile" class="name">{{ comment.author.displayName }}</RouterLink>
          <span class="muted">@{{ comment.author.username }}</span>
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

      <p class="content" data-test="comment-content">{{ comment.content }}</p>

      <div class="actions">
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
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.by {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
  min-width: 0;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.name {
  color: inherit;
  font-weight: 700;
  text-decoration: none;
}
.name:hover {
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
.content {
  margin: 2px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  margin: 4px 0 -4px -4px; /* ハートの絵を、本文の左の端にそろえる */
}
</style>
