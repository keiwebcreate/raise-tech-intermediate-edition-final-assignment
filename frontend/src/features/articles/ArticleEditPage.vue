<script setup lang="ts">
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { fetchPost, type PostDetail } from '@/features/posts/postsApi'
import { toApiError } from '@/shared/api/errors'
import { useGoBack } from '@/shared/layout/useGoBack'
import LoadFailed from '@/shared/LoadFailed.vue'
import ArticleEditor from './ArticleEditor.vue'
import ArticleEditorBar from './ArticleEditorBar.vue'
import { fromArticle, type ArticleDraft } from './articleForm'

// 公開した記事の編集。開けるのは自分の記事だけ（N-24）。他人の記事の中身は、画面に出さない
const route = useRoute()
const goBack = useGoBack()

type State =
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'failed' }
  | { kind: 'ready'; key: number; post: PostDetail; draft: ArticleDraft }
const state = shallowRef<State>({ kind: 'loading' })

// 記事の番号。ほかの画面へ移る途中は null
const postId = computed(() => (route.name === 'article-edit' ? Number(route.params.id) : null))
let generation = 0 // 待つ間に別の記事や画面へ移ったら、遅れた返事は使わない
onUnmounted(() => (generation += 1))

async function load(id: number) {
  generation += 1
  const current = generation
  state.value = { kind: 'loading' }
  try {
    const post = await fetchPost(id)
    if (current !== generation) return
    if (!post.mine || post.type !== 'article' || !post.article) {
      state.value = { kind: 'notFound' }
      return
    }
    // 知らない種類のブロックがあれば開かない（保存すると、そのブロックが消える）
    const draft = fromArticle(post.article)
    state.value = draft ? { kind: 'ready', key: current, post, draft } : { kind: 'failed' }
  } catch (failure) {
    if (current !== generation) return
    state.value = {
      kind: toApiError(failure).code === 'POST_NOT_FOUND' ? 'notFound' : 'failed',
    }
  }
}

watch(
  postId,
  (id) => {
    if (id === null) generation += 1
    else void load(id)
  },
  { immediate: true },
)

function reload() {
  if (postId.value !== null) void load(postId.value)
}
</script>

<template>
  <ArticleEditor
    v-if="state.kind === 'ready'"
    :key="state.key"
    :target="{ mode: 'edit', post: state.post, draft: state.draft }"
  />
  <div v-else>
    <ArticleEditorBar title="記事の編集" @close="goBack" />
    <v-skeleton-loader v-if="state.kind === 'loading'" type="list-item-avatar-three-line" />
    <p v-else-if="state.kind === 'notFound'" class="text-center pa-8">この投稿は見つかりません</p>
    <LoadFailed v-else test-id="reload" @reload="reload" />
  </div>
</template>
