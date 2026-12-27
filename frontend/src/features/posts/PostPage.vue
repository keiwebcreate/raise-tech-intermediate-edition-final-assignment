<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { toApiError } from '@/shared/api/errors'
import { useGoBack } from '@/shared/layout/useGoBack'
import PostCard from './PostCard.vue'
import { onPostEvent } from './postEvents'
import { fetchPost, type Post } from './postsApi'

// 投稿の詳細（S-04）。コメントは、コメントの機能で足す
const route = useRoute()
const goBack = useGoBack()

// ほかの画面へ移る途中は null
const postId = computed(() => (route.name === 'post' ? Number(route.params.id) : null))

const post = shallowRef<Post | null>(null)
const state = ref<'loading' | 'ready' | 'notFound' | 'failed'>('loading')
let shownId = 0
let generation = 0

async function load() {
  generation += 1
  const current = generation
  state.value = 'loading'
  post.value = null
  try {
    const found = await fetchPost(shownId)
    if (current !== generation) return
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

onPostEvent((event) => {
  if (event.type === 'updated' && event.post.id === post.value?.id) post.value = event.post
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
    <PostCard v-else-if="post" :post="post" detail />
  </div>
</template>
