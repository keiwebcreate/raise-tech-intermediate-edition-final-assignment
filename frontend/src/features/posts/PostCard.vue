<script setup lang="ts">
import {
  mdiAccountCircle,
  mdiCommentOutline,
  mdiDeleteOutline,
  mdiDotsHorizontal,
  mdiPencilOutline,
} from '@mdi/js'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BookCover from '@/features/books/BookCover.vue'
import FollowButton from '@/features/follows/FollowButton.vue'
import HashtagText from '@/features/hashtags/HashtagText.vue'
import LikeButton from '@/features/likes/LikeButton.vue'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { formatExact, formatRelative } from '@/shared/date'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useComposerStore } from './composerStore'
import { emitPostEvent } from './postEvents'
import { deletePost, type Post, type PostDetail } from './postsApi'
import PostMediaGrid from './PostMediaGrid.vue'

// 投稿1件（timeline.md 3.1）。detail は投稿の詳細（S-04）の形
const props = defineProps<{ post: Post | PostDetail; detail?: boolean }>()
// 詳細で吹き出しを押した（コメントの入力欄へ移る）
const emit = defineEmits<{ comment: [] }>()

// 投稿した人のフォローのボタンは、詳細だけに出す
const followTarget = computed(() => {
  const { author } = props.post
  return props.detail && 'following' in author ? author : null
})

const router = useRouter()
const route = useRoute()

// 付いた本のページ。その本のページの中では今の URL のまま（「投稿」タブから「感想」へ戻さない）
const bookTo = computed(() => {
  const id = props.post.book?.id
  return route.name === 'book' && Number(route.params.id) === id ? route.fullPath : `/books/${id}`
})
const snackbar = useSnackbarStore()
const composer = useComposerStore()

const confirming = ref(false)
const removing = ref(false)

// カードのどこを押しても詳細へ。ただしリンク・ボタン・メニューの上と、文字を選んでいる間は移らない
function openDetail(event: MouseEvent) {
  if (props.detail) return
  if ((event.target as HTMLElement).closest('a, button')) return
  if (window.getSelection()?.toString()) return
  void router.push(`/posts/${props.post.id}`)
}

async function remove() {
  if (removing.value) return
  removing.value = true
  try {
    await deletePost(props.post.id)
    snackbar.show('投稿を削除しました')
    emitPostEvent({ type: 'deleted', id: props.post.id })
  } catch (error) {
    const failure = toApiError(error)
    snackbar.show(
      (failure.status ?? 0) >= 500
        ? '削除に失敗しました。時間をおいて再度お試しください'
        : failure.message,
    )
    // もう消えていた投稿は、一覧からも外す（詳細なら前の画面へ）
    if (failure.code === 'POST_NOT_FOUND') emitPostEvent({ type: 'deleted', id: props.post.id })
  } finally {
    removing.value = false
    confirming.value = false
  }
}
</script>

<template>
  <!-- キーボードでは、日時のリンクから詳細を開ける -->
  <article class="post" :class="{ clickable: !detail }" @click="openDetail">
    <RouterLink
      :to="`/users/${post.author.username}`"
      class="avatar"
      tabindex="-1"
      aria-hidden="true"
    >
      <v-avatar size="40">
        <v-img v-if="post.author.iconUrl" :src="post.author.iconUrl" alt="" />
        <v-icon v-else :icon="mdiAccountCircle" size="40" />
      </v-avatar>
    </RouterLink>

    <div class="body">
      <div class="head">
        <div class="by">
          <RouterLink :to="`/users/${post.author.username}`" class="name" data-test="author">
            {{ post.author.displayName }}
          </RouterLink>
          <span class="muted">@{{ post.author.username }}</span>
          <template v-if="!detail">
            <RouterLink
              :to="`/posts/${post.id}`"
              class="muted time"
              :title="formatExact(post.createdAt)"
            >
              <time :datetime="post.createdAt">{{ formatRelative(post.createdAt) }}</time>
            </RouterLink>
            <span v-if="post.editedAt" class="muted">編集済み</span>
          </template>
        </div>

        <FollowButton v-if="followTarget" :user="followTarget" class="ml-auto" />

        <v-menu v-if="post.mine || post.canDelete" location="bottom end">
          <template #activator="{ props: menu }">
            <v-btn
              v-bind="menu"
              :icon="mdiDotsHorizontal"
              variant="text"
              size="small"
              density="comfortable"
              aria-label="投稿のメニュー"
              data-test="menu"
            />
          </template>
          <v-list density="compact">
            <v-list-item
              v-if="post.mine"
              :prepend-icon="mdiPencilOutline"
              data-test="edit"
              @click="composer.openEdit(post)"
            >
              編集
            </v-list-item>
            <v-list-item
              v-if="post.canDelete"
              :prepend-icon="mdiDeleteOutline"
              base-color="error"
              data-test="delete"
              @click="confirming = true"
            >
              削除
            </v-list-item>
          </v-list>
        </v-menu>
      </div>

      <p class="content" data-test="content"><HashtagText :text="post.content" /></p>

      <PostMediaGrid v-if="post.media.length > 0" :media="post.media" />

      <RouterLink v-if="post.book" :to="bookTo" class="book">
        <BookCover :title="post.book.title" />
        <span class="book-text">
          <span class="book-title">{{ post.book.title }}</span>
          <small v-if="post.book.authors" class="muted">{{ post.book.authors }}</small>
        </span>
      </RouterLink>

      <p v-if="detail" class="muted exact">
        <time :datetime="post.createdAt">{{ formatExact(post.createdAt) }}</time>
        <span v-if="post.editedAt"> · 編集済み</span>
      </p>

      <div class="actions">
        <!-- 一覧では詳細へ。詳細では入力欄へ。数は 0 でも出す -->
        <v-btn
          class="comment-count"
          variant="text"
          size="small"
          density="comfortable"
          min-width="32"
          :to="detail ? undefined : `/posts/${post.id}`"
          :prepend-icon="mdiCommentOutline"
          :aria-label="`コメント ${post.commentCount} 件`"
          data-test="comment-count"
          @click="detail && emit('comment')"
        >
          {{ post.commentCount }}
        </v-btn>
        <LikeButton :post="post" />
      </div>
    </div>

    <ConfirmDialog
      v-model="confirming"
      message="この投稿を削除しますか？ コメントといいねも消えます"
      confirm-label="削除する"
      danger
      :loading="removing"
      @confirm="remove"
    />
  </article>
</template>

<style scoped>
.post {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.post.clickable {
  cursor: pointer;
}
.post.clickable:hover {
  background: rgba(var(--v-theme-primary), 0.03);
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
  font-size: 0.9375rem;
  text-decoration: none;
}
.name:hover {
  text-decoration: underline;
}
.muted {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.time {
  text-decoration: none;
}
.time:hover {
  text-decoration: underline;
}
.content {
  margin: 2px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.book {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  padding: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  color: inherit;
  text-decoration: none;
}
.book-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.book-title {
  font-weight: 700;
}
.actions {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 4px 0 -4px -4px; /* 左端の絵を、本文の左の端にそろえる */
}
.comment-count {
  min-height: 24px; /* 押せる広さ */
  padding: 0 4px;
  letter-spacing: normal;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.exact {
  margin: 8px 0 0;
  font-size: 0.875rem;
}
</style>
