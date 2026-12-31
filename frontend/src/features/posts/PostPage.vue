<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import CommentSection from '@/features/comments/CommentSection.vue'
import type { EventDetail } from '@/features/events/eventsApi'
import { toApiError } from '@/shared/api/errors'
import { useGoBack } from '@/shared/layout/useGoBack'
import { useFollowStore } from '@/features/follows/followStore'
import PostCard from './PostCard.vue'
import { onPostEvent } from './postEvents'
import { fetchPost, type Post, type PostDetail } from './postsApi'
import { usePostReactions } from './usePostReactions'

// 投稿の詳細（S-04）。下に、コメント欄を出す
const route = useRoute()
const goBack = useGoBack()
const follows = useFollowStore()
const reactions = usePostReactions()

// ほかの画面へ移る途中は null
const postId = computed(() => (route.name === 'post' ? Number(route.params.id) : null))

const post = shallowRef<PostDetail | null>(null)
const state = ref<'loading' | 'ready' | 'notFound' | 'failed'>('loading')
let shownId = 0
let generation = 0
let leaving = false // 消えた投稿から戻っている途中。知らせが続けて届いても、戻るのは1回

// 投稿を読んで出す。待つ間に、次の読み込み・別の投稿・新しい知らせがあれば、返事も失敗も使わない
async function read(id: number) {
  generation += 1
  const current = generation
  const followMark = follows.mark()
  const reactionMark = reactions.mark()
  try {
    const found = await fetchPost(id)
    if (current !== generation) return
    follows.learn([found.author], followMark)
    reactions.learn([found], reactionMark)
    post.value = found
    state.value = 'ready'
  } catch (failure) {
    if (current === generation) throw failure
  }
}

// もうない・見てはいけない投稿は、出していた中身を消す
function showMissing() {
  generation += 1 // この前に始めた読み直しの返事は使わない
  post.value = null
  state.value = 'notFound'
}

// 画面を消さずに読み直す。もうないなら「見つかりません」。ほかの失敗は、何も出さず今の表示のまま
async function reread(id: number) {
  try {
    await read(id)
  } catch (failure) {
    if (toApiError(failure).code === 'POST_NOT_FOUND') showMissing()
  }
}

async function load() {
  state.value = 'loading'
  post.value = null
  try {
    await read(shownId)
  } catch (failure) {
    state.value = toApiError(failure).code === 'POST_NOT_FOUND' ? 'notFound' : 'failed'
  }
}

// 申し込み・取り消しの知らせを受ける関数。知らせは遅れて届くことがあるので、描いたときの投稿の番号を
// 覚えておく（届いたときの post.id は、もう次の投稿の番号かもしれない）
function eventListeners(id: number) {
  return {
    'event-change': (event: EventDetail) => {
      if (post.value?.id !== id) return
      generation += 1 // この前に始めた読み直しの返事は、もう古い
      post.value = { ...post.value, event }
    },
    'event-stale': () => {
      if (post.value?.id === id) void reread(id)
    },
  }
}

// コメント欄の知らせを受ける関数。上と同じく、描いたときの投稿の番号を覚えておく
function commentListeners(id: number) {
  return {
    missing: () => {
      if (post.value?.id === id) showMissing()
    },
  }
}

watch(
  postId,
  (id) => {
    if (id === null) return
    shownId = id
    leaving = false // 投稿から投稿へ移るときは、同じ部品が使い回される
    void load()
  },
  { immediate: true },
)

const comments = useTemplateRef<InstanceType<typeof CommentSection>>('comments')

// コメントが増えた・減ったら、投稿の数を合わせる
function addComments(delta: number) {
  if (!post.value) return
  post.value = { ...post.value, commentCount: Math.max(0, post.value.commentCount + delta) }
}

// 直した・中止した知らせ。author のフォローの項目・event の参加者・記事の全文は知らせにないので、
// 今のを残す。URL は古くなっているかもしれないので残さない。
// イベントと記事はすぐ読み直す（もうないなら「見つかりません」、ほかの失敗は今の表示のまま）
function showUpdated(updated: Post, current: PostDetail) {
  const participantsPreview = current.event?.participantsPreview ?? []
  post.value = {
    ...updated,
    author: current.author,
    event: updated.event && { ...updated.event, participantsPreview },
    article: updated.article && current.article && { ...current.article, ...updated.article },
  }
  if (updated.event || updated.article) void reread(updated.id)
}

onPostEvent((event) => {
  if (event.type === 'updated' && event.post.id === post.value?.id) {
    showUpdated(event.post, post.value)
  }
  if (event.type === 'deleted' && event.id === post.value?.id && !leaving) {
    leaving = true
    void goBack()
  }
})
</script>

<template>
  <div>
    <v-skeleton-loader v-if="state === 'loading'" type="list-item-avatar-three-line" />
    <p v-else-if="state === 'notFound'" class="text-center pa-8">この投稿は見つかりません</p>
    <div v-else-if="state === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">読み込みに失敗しました</p>
      <v-btn color="primary" data-test="reload" @click="load">もう一度読み込む</v-btn>
    </div>
    <template v-else-if="post">
      <PostCard
        :post="post"
        detail
        v-on="eventListeners(post.id)"
        @comment="comments?.focusInput()"
      />
      <CommentSection
        ref="comments"
        :key="post.id"
        :post-id="post.id"
        v-on="commentListeners(post.id)"
        @count="addComments"
      />
    </template>
  </div>
</template>
