<script setup lang="ts">
import { mdiAccountCircle } from '@mdi/js'
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { useFollowStore } from '@/features/follows/followStore'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { onCommentEvent } from './commentEvents'
import CommentForm from './CommentForm.vue'
import CommentItem from './CommentItem.vue'
import { useCommentLikeStore } from './commentLikeStore'
import { createComment, deleteComment, fetchComments, type Comment } from './commentsApi'
import { addOwn, addPage, emptyList, removeComment } from './commentState'

// 投稿の詳細（S-04）のコメント欄（comment.md 4章）。別の投稿では、部品ごと作り直す
const props = defineProps<{ postId: number }>()
// 投稿に直接付いたコメントが増えた・減った（投稿のコメント数を合わせる）
const emit = defineEmits<{ count: [delta: number] }>()

const auth = useAuthStore()
const follows = useFollowStore()
const likes = useCommentLikeStore()
const snackbar = useSnackbarStore()

const list = shallowRef(emptyList())
const status = ref<'loading' | 'ready' | 'failed'>('loading')
const loadingMore = ref(false)
const moreFailed = ref(false)
const missing = ref('') // 投稿が消されていたときの文言（読み直しても同じなので、ボタンを出さない）
const empty = computed(
  () =>
    status.value === 'ready' &&
    list.value.loaded.length + list.value.own.length === 0 &&
    list.value.nextCursor === null,
)

let alive = true // 画面を離れたあとに届いた返事は使わない
onUnmounted(() => (alive = false))

function learnMissing(error: unknown) {
  const failure = toApiError(error)
  if (failure.code === 'POST_NOT_FOUND') missing.value = failure.message
}

// 読んで、フォローといいねの状態も合わせる
async function fetchPage(cursor: string | null) {
  const followMark = follows.mark()
  const likeMark = likes.mark()
  const page = await fetchComments(props.postId, cursor)
  follows.learn(
    page.items.map((comment) => comment.author),
    followMark,
  )
  likes.learn(page.items, likeMark)
  return page
}

async function load() {
  status.value = 'loading'
  try {
    const page = await fetchPage(null)
    if (!alive) return
    list.value = addPage(list.value, page)
    status.value = 'ready'
  } catch (error) {
    if (!alive) return
    learnMissing(error)
    status.value = 'failed'
  }
}

async function loadMore() {
  const cursor = list.value.nextCursor
  if (cursor === null || loadingMore.value) return
  loadingMore.value = true
  moreFailed.value = false
  try {
    const page = await fetchPage(cursor)
    if (alive) list.value = addPage(list.value, page)
  } catch (error) {
    learnMissing(error)
    moreFailed.value = true
  } finally {
    loadingMore.value = false
  }
}

async function send(content: string) {
  const created = await createComment(props.postId, { content })
  if (!alive) return
  list.value = addOwn(list.value, created)
  emit('count', 1)
}

// 一覧から外す。2回知らせが来ても、数は1回だけ減らす
function drop(id: number) {
  if (list.value.removed.has(id)) return
  const found = [...list.value.loaded, ...list.value.own].find((comment) => comment.id === id)
  list.value = removeComment(list.value, id)
  if (found && found.parentCommentId === null) emit('count', -1)
}

onCommentEvent((event) => drop(event.id))

void load()

// 削除。確かめてから消す
const section = useTemplateRef<HTMLElement>('section')
const target = shallowRef<Comment | null>(null)
const confirming = ref(false)
const removing = ref(false)
let pressed: HTMLElement | null = null // 押した「削除」

const confirmMessage = computed(() =>
  (target.value?.replyCount ?? 0) > 0
    ? 'このコメントを削除しますか？ このコメントへの返信も消えます'
    : 'このコメントを削除しますか？',
)

function askRemove(comment: Comment, button: HTMLElement) {
  target.value = comment
  pressed = button
  confirming.value = true
}

async function remove() {
  const comment = target.value
  if (!comment || removing.value) return
  removing.value = true
  try {
    await deleteComment(comment.id)
    snackbar.show('コメントを削除しました')
    drop(comment.id)
  } catch (error) {
    const failure = toApiError(error)
    snackbar.show(
      (failure.status ?? 0) >= 500
        ? '削除に失敗しました。時間をおいて再度お試しください'
        : failure.message,
    )
    if (failure.code === 'COMMENT_NOT_FOUND') drop(comment.id)
  } finally {
    removing.value = false
    confirming.value = false
  }
}

// 閉じたあと：消せたときはコメント欄へ、やめた・失敗したときは「削除」へフォーカスを戻す
watch(confirming, async (open) => {
  if (open) return
  await nextTick()
  const removed = target.value !== null && list.value.removed.has(target.value.id)
  const next = removed ? section.value : pressed
  next?.focus({ preventScroll: true })
})

const form = useTemplateRef<InstanceType<typeof CommentForm>>('form')
defineExpose({ focusInput: () => form.value?.focus() })
</script>

<template>
  <section ref="section" class="comments" tabindex="-1" aria-label="コメント">
    <div class="write">
      <v-avatar size="32" class="avatar" aria-hidden="true">
        <v-img v-if="auth.user?.iconUrl" :src="auth.user.iconUrl" alt="" />
        <v-icon v-else :icon="mdiAccountCircle" size="32" />
      </v-avatar>
      <CommentForm
        ref="form"
        class="form"
        label="コメント"
        placeholder="コメントを入力"
        submit-label="コメントする"
        :send="send"
      />
    </div>

    <v-skeleton-loader v-if="status === 'loading'" type="list-item-avatar-two-line@2" />
    <div v-else-if="status === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">{{ missing || '読み込みに失敗しました' }}</p>
      <v-btn v-if="!missing" color="primary" data-test="reload-comments" @click="load">
        もう一度読み込む
      </v-btn>
    </div>
    <p v-else-if="empty" class="text-center text-medium-emphasis pa-8">まだコメントはありません</p>

    <ul v-if="list.loaded.length > 0" class="list">
      <li v-for="comment in list.loaded" :key="comment.id">
        <CommentItem :comment="comment" @remove="(button) => askRemove(comment, button)" />
      </li>
    </ul>

    <!-- 続きは、ボタンを押して読む。自分が書いたものは、この下に出る -->
    <div v-if="list.nextCursor !== null" class="text-center pa-3">
      <p v-if="moreFailed" role="alert" class="mb-2">{{ missing || '読み込みに失敗しました' }}</p>
      <v-btn
        v-if="!missing"
        variant="text"
        color="primary"
        :loading="loadingMore"
        data-test="more-comments"
        @click="loadMore"
      >
        さらに表示
      </v-btn>
    </div>

    <ul v-if="list.own.length > 0" class="list">
      <li v-for="comment in list.own" :key="comment.id">
        <CommentItem :comment="comment" @remove="(button) => askRemove(comment, button)" />
      </li>
    </ul>

    <ConfirmDialog
      v-model="confirming"
      :message="confirmMessage"
      confirm-label="削除する"
      danger
      :loading="removing"
      @confirm="remove"
    />
  </section>
</template>

<style scoped>
.comments:focus {
  outline: none;
}
.write {
  display: flex;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.avatar {
  flex: none;
}
.form {
  flex: 1;
  min-width: 0;
}
.list {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
