<script setup lang="ts">
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { fetchGroup, type GroupOption } from '@/features/groups/groupsApi'
import { toOption } from '@/features/groups/groupStatus'
import { NOT_POSTABLE_MESSAGE, type DroppedPlace } from '@/features/posts/placeHint'
import type { AttachedBook } from '@/features/books/booksApi'
import { toApiError } from '@/shared/api/errors'
import { useGoBack } from '@/shared/layout/useGoBack'
import LoadFailed from '@/shared/LoadFailed.vue'
import { fetchArticleDraft } from './articleDraftsApi'
import ArticleEditor from './ArticleEditor.vue'
import ArticleEditorBar from './ArticleEditorBar.vue'
import { fromSavedDraft, type ArticleDraft } from './articleForm'

// 記事を書く・下書きの続きを書く（S-17）。?group= があれば、そのグループに出す形で開く。
// グループを読めなかったときは、「自分のタイムライン」で開かない（全員への公開を防ぐ）
const route = useRoute()
const goBack = useGoBack()

type Saved = { id: number; draft: ArticleDraft; book: AttachedBook | null; updatedAt: string }
type State =
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'failed' }
  | {
      kind: 'ready'
      key: number
      place: GroupOption | null
      dropped?: DroppedPlace
      saved?: Saved
    }
const state = shallowRef<State>({ kind: 'loading' })

// 開くもの。new:{?group= の文字} か draft:{下書きの番号}。ほかの画面へ移る途中は null
const source = computed(() => {
  if (route.name === 'article-new') return `new:${String(route.query.group ?? '')}`
  if (route.name === 'article-draft-edit') return `draft:${String(route.params.id)}`
  return null
})
let shown: string | null = null // 今開いているもの
let generation = 0 // 待つ間に別のグループや画面へ移ったら、遅れた返事は使わない
onUnmounted(() => (generation += 1))

// 書いている画面で下書きを作った。URL が下書きのものに変わっても、画面を作り直さない
function onDrafted(id: number) {
  shown = `draft:${id}`
}

async function load() {
  shown = source.value
  if (shown === null) return
  generation += 1
  const current = generation
  const open = (place: GroupOption | null, dropped?: DroppedPlace) => {
    state.value = { kind: 'ready', key: current, place, dropped }
  }
  if (shown.startsWith('draft:')) return loadDraft(Number(shown.slice('draft:'.length)), current)
  const query = shown.slice('new:'.length)
  if (!/^\d+$/.test(query)) return open(null)

  state.value = { kind: 'loading' }
  try {
    const group = await fetchGroup(Number(query), { verifyUser: true })
    if (current !== generation) return
    if (group.myStatus === 'owner' || group.myStatus === 'member') open(toOption(group))
    else open(null, { from: group.name, message: NOT_POSTABLE_MESSAGE })
  } catch (failure) {
    if (current !== generation) return
    if (toApiError(failure).status === 404) open(null, { from: '', message: NOT_POSTABLE_MESSAGE })
    else state.value = { kind: 'failed' }
  }
}

// 出す場所は下書きのまま渡す。抜けたグループは、出す場所の欄が見つけて知らせる
async function loadDraft(id: number, current: number) {
  state.value = { kind: 'loading' }
  try {
    const found = await fetchArticleDraft(id)
    if (current !== generation) return
    // 知らない種類のブロックがあれば開かない（保存すると、そのブロックが消える）
    const draft = fromSavedDraft(found)
    state.value = draft
      ? {
          kind: 'ready',
          key: current,
          place: found.group,
          saved: { id: found.id, draft, book: found.book, updatedAt: found.updatedAt },
        }
      : { kind: 'failed' }
  } catch (failure) {
    if (current !== generation) return
    state.value = {
      kind: toApiError(failure).code === 'DRAFT_NOT_FOUND' ? 'notFound' : 'failed',
    }
  }
}

watch(
  source,
  (next) => {
    if (next === null) generation += 1
    else if (next !== shown) void load()
  },
  { immediate: true },
)
</script>

<template>
  <ArticleEditor
    v-if="state.kind === 'ready'"
    :key="state.key"
    :target="{ mode: 'create', place: state.place, dropped: state.dropped, saved: state.saved }"
    @drafted="onDrafted"
  />
  <div v-else>
    <ArticleEditorBar title="記事を書く" @close="goBack" />
    <v-skeleton-loader v-if="state.kind === 'loading'" type="list-item-avatar-three-line" />
    <p v-else-if="state.kind === 'notFound'" class="text-center pa-8">この下書きは見つかりません</p>
    <LoadFailed v-else test-id="reload" @reload="load" />
  </div>
</template>
