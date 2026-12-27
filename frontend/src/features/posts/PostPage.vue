<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import CommentSection from '@/features/comments/CommentSection.vue'
import { toApiError } from '@/shared/api/errors'
import { useGoBack } from '@/shared/layout/useGoBack'
import { useFollowStore } from '@/features/follows/followStore'
import { usePostLikeStore } from '@/features/likes/postLikeStore'
import PostCard from './PostCard.vue'
import { onPostEvent } from './postEvents'
import { fetchPost, type PostDetail } from './postsApi'

// 投稿の詳細（S-04）。下に、コメント欄を出す
const route = useRoute()
const goBack = useGoBack()
const follows = useFollowStore()
const likes = usePostLikeStore()

// ほかの画面へ移る途中は null
const postId = computed(() => (route.name === 'post' ? Number(route.params.id) : null))

const post = shallowRef<PostDetail | null>(null)
const state = ref<'loading' | 'ready' | 'notFound' | 'failed'>('loading')
let shownId = 0
let generation = 0

async function load() {
  generation += 1
  const current = generation
  state.value = 'loading'
  post.value = null
  const followMark = follows.mark()
  const likeMark = likes.mark()
  try {
    const found = await fetchPost(shownId)
    if (current !== generation) return
    follows.learn([found.author], followMark)
    likes.learn([found], likeMark)
    post.value = found
    state.value = 'ready'
  } catch (failure) {
    if (current !== generation) return
    state.value = toApiError(failure).code === 'POST_NOT_FOUND' ? 'notFound' : 'failed'
  }
}

watch(
  postId,
  (id) => {
    if (id === null) return
    shownId = id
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

onPostEvent((event) => {
  if (event.type === 'updated' && event.post.id === post.value?.id) {
    // 知らせの投稿の author にはフォローの項目が、event には URL と参加者がないので、今のを残す
    post.value = { ...event.post, author: post.value.author, event: post.value.event }
  }
  if (event.type === 'deleted' && event.id === post.value?.id) void goBack()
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
      <PostCard :post="post" detail @comment="comments?.focusInput()" />
      <CommentSection ref="comments" :key="post.id" :post-id="post.id" @count="addComments" />
    </template>
  </div>
</template>
