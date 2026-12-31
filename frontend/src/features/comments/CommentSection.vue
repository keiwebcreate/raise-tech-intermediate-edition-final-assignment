<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { useFollowStore } from '@/features/follows/followStore'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import type { CursorPage } from '@/shared/useCursorList'
import { onCommentEvent } from './commentEvents'
import CommentForm from './CommentForm.vue'
import CommentThread from './CommentThread.vue'
import { useCommentLikeStore } from './commentLikeStore'
import {
  createComment,
  deleteComment,
  fetchComments,
  fetchReplies,
  type Comment,
} from './commentsApi'
import {
  addOwn,
  addPage,
  addReply,
  emptyTree,
  isRemoved,
  removeFromTree,
  repliesOf,
  rowsOf,
} from './commentState'
import ReplyForm from './ReplyForm.vue'
import { useReplyForm } from './useReplyForm'
import { useReplyThreads } from './useReplyThreads'

// 投稿の詳細（S-04）のコメント欄と返信（comment.md 4章）。別の投稿では、部品ごと作り直す
const props = defineProps<{ postId: number }>()
// count：投稿に直接付いたコメントが増えた・減った（投稿のコメント数を合わせる）
// missing：読み込みで、投稿がもうないと分かった
const emit = defineEmits<{ count: [delta: number]; missing: [] }>()

const auth = useAuthStore()
const follows = useFollowStore()
const likes = useCommentLikeStore()
const snackbar = useSnackbarStore()

const tree = shallowRef(emptyTree())
const list = computed(() => tree.value.top)
const rows = computed(() => rowsOf(list.value))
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
  if (failure.code !== 'POST_NOT_FOUND') return
  missing.value = failure.message
  emit('missing')
}

// 読んで、フォローといいねの状態も合わせる
async function readPage(read: () => Promise<CursorPage<Comment>>) {
  const followMark = follows.mark()
  const likeMark = likes.mark()
  const page = await read()
  follows.learn(
    page.items.map((comment) => comment.author),
    followMark,
  )
  likes.learn(page.items, likeMark)
  return page
}
const fetchPage = (cursor: string | null) => readPage(() => fetchComments(props.postId, cursor))

const addTop = (page: CursorPage<Comment>) => {
  tree.value = { ...tree.value, top: addPage(list.value, page) }
}

async function load() {
  status.value = 'loading'
  try {
    const page = await fetchPage(null)
    if (!alive) return
    addTop(page)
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
    if (alive) addTop(page)
  } catch (error) {
    learnMissing(error)
    moreFailed.value = true
  } finally {
    loadingMore.value = false
  }
}

async function send(content: string, requestKey: string) {
  const created = await createComment(props.postId, { content, requestKey })
  if (!alive) return
  tree.value = { ...tree.value, top: addOwn(list.value, created) }
  emit('count', 1)
}

// 返信
const replyFormRef = useTemplateRef<InstanceType<typeof ReplyForm>[]>('replyForm') // 出るのは1つ
// 返信の中の欄は、返信を隠すと一緒に隠れる
function reveal(comment: Comment) {
  if (comment.rootCommentId !== null) threads.open(comment.rootCommentId)
}
const replying = useReplyForm(() => replyFormRef.value?.[0], reveal)
const replyTarget = computed(() => replying.target.value?.comment)

const threads = useReplyThreads({
  tree,
  fetchPage: (rootId, cursor) => readPage(() => fetchReplies(rootId, cursor)),
  onGone: (rootId) => drop(rootId),
  isAlive: () => alive,
})

async function sendReply(content: string, requestKey: string) {
  const parent = replyTarget.value
  if (!parent) return
  let created: Comment
  try {
    const input = { content, parentCommentId: parent.id, requestKey }
    created = await createComment(props.postId, input)
  } catch (error) {
    // 失敗の文言は欄の上に出るので、隠れていたら開く
    if (alive && !isRemoved(tree.value, parent)) reveal(parent)
    throw error
  }
  if (!alive) return
  tree.value = addReply(tree.value, created)
  // 返信が閉じていたら開く。読み込みが失敗しても、書いた返信は出る
  if (!isRemoved(tree.value, created)) threads.open(created.rootCommentId!)
  replying.sent(parent.id)
}

// 下に付いた返信もまとめて外す。2回知らせが来ても、数は1回だけ減らす
function drop(id: number) {
  const before = tree.value
  const next = removeFromTree(before, id)
  if (next === before) return
  tree.value = next
  replying.drop((comment) => isRemoved(next, comment))
  if (next.top !== before.top && next.top.removed.size > before.top.removed.size) emit('count', -1)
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
  const removed = target.value !== null && isRemoved(tree.value, target.value)
  const next = removed ? section.value : pressed
  next?.focus({ preventScroll: true })
})

const form = useTemplateRef<InstanceType<typeof CommentForm>>('form')
defineExpose({ focusInput: () => form.value?.focus() })
</script>

<template>
  <section ref="section" class="comments" tabindex="-1" aria-label="コメント">
    <div class="write">
      <UserAvatar
        class="avatar"
        aria-hidden="true"
        :icon-url="auth.user?.iconUrl ?? null"
        :size="32"
      />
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

    <ul v-if="rows.length > 0" class="list">
      <li v-for="row in rows" :key="row.key">
        <CommentThread
          v-if="row.comment"
          :comment="row.comment"
          :replies="repliesOf(tree, row.comment.id)"
          :thread="threads.threads.get(row.comment.id)"
          @toggle="threads.toggle(row.comment.id)"
          @more="threads.loadMore(row.comment.id)"
          @reload="threads.load(row.comment.id)"
          @reply="replying.open"
          @remove="askRemove"
        >
          <template #after="{ comment }">
            <ReplyForm
              v-if="replyTarget?.id === comment.id"
              ref="replyForm"
              :username="comment.author.username"
              :send="sendReply"
              @cancel="replying.cancel"
            />
          </template>
        </CommentThread>

        <!-- 続きは、ボタンを押して読む。自分が書いたものは、この下に出る -->
        <div v-else class="text-center pa-3">
          <p v-if="moreFailed" role="alert" class="mb-2">
            {{ missing || '読み込みに失敗しました' }}
          </p>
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
    <ConfirmDialog
      v-model="replying.confirming.value"
      message="編集内容を破棄しますか？"
      confirm-label="破棄する"
      danger
      @confirm="replying.discard"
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
