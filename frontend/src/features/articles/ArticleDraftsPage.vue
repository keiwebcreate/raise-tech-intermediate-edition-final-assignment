<script setup lang="ts">
import { nextTick, onUnmounted, ref, shallowRef, useTemplateRef } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { formatSavedAt } from '@/shared/date'
import LoadFailed from '@/shared/LoadFailed.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { hasVisibleCharacter } from '@/shared/text'
import {
  deleteArticleDraft,
  fetchArticleDrafts,
  type ArticleDraftSummary,
} from './articleDraftsApi'
import { editDraftPath } from './articleLinks'

// 記事の下書きの一覧（S-18）。本人の下書きが、届いた順（新しい順）に全部出る（20件まで）
const auth = useAuthStore()
const snackbar = useSnackbarStore()

const status = ref<'loading' | 'failed' | 'ready'>('loading')
const items = shallowRef<ArticleDraftSummary[]>([])
let generation = 0 // 画面を離れたあとの返事は使わない
let left = false
onUnmounted(() => {
  generation += 1
  left = true
})

async function load() {
  generation += 1
  const current = generation
  status.value = 'loading'
  try {
    const found = await fetchArticleDrafts()
    if (current !== generation) return
    items.value = found
    status.value = 'ready'
  } catch {
    if (current === generation) status.value = 'failed'
  }
}

void load()

const titleOf = (item: ArticleDraftSummary) =>
  hasVisibleCharacter(item.title) ? item.title : '（題名なし）'

// ---- 削除 ----

const root = useTemplateRef<HTMLElement>('root')
const confirming = ref(false)
const removing = ref(false)
let chosen: ArticleDraftSummary | null = null // 確認を出している1件
let opener: HTMLElement | null = null // 押した「削除」

function ask(item: ArticleDraftSummary, event: Event) {
  if (removing.value) return
  chosen = item
  opener = event.currentTarget as HTMLElement
  confirming.value = true
}

// 確認が閉じきる前に移すと、ダイアログに戻されるので、次の描画まで待つ
async function focusAfterClose(element: () => HTMLElement | null | undefined) {
  confirming.value = false
  await nextTick()
  element()?.focus()
}

const cancel = () => focusAfterClose(() => opener)

// 消した1件を外して、次の1件（なければ前の1件、0件なら「下書きはありません」）へ移る
async function drop(id: number) {
  const index = items.value.findIndex((item) => item.id === id)
  const rest = items.value.filter((item) => item.id !== id)
  const next = rest[index] ?? rest[index - 1]
  items.value = rest
  snackbar.show('下書きを削除しました')
  await focusAfterClose(() =>
    root.value?.querySelector<HTMLElement>(
      next ? `[data-draft-id="${next.id}"] a` : '[data-test="no-drafts"]',
    ),
  )
}

async function remove() {
  const item = chosen
  if (!item || !confirming.value || removing.value) return
  removing.value = true
  const me = auth.user?.id
  let failure = ''
  try {
    await deleteArticleDraft(item.id)
  } catch (error) {
    const { code, status: httpStatus, message } = toApiError(error)
    // もう消えていた下書きは、消せたときと同じにする
    if (code !== 'DRAFT_NOT_FOUND') {
      failure =
        (httpStatus ?? 0) >= 500 ? '削除に失敗しました。時間をおいて再度お試しください' : message
    }
  }
  removing.value = false
  if (auth.user?.id !== me) return
  if (failure) {
    snackbar.show(failure)
    if (!left) await focusAfterClose(() => opener)
  } else if (left) {
    snackbar.show('下書きを削除しました')
  } else {
    await drop(item.id)
  }
}
</script>

<template>
  <div ref="root">
    <v-skeleton-loader v-if="status === 'loading'" type="list-item-three-line@3" />
    <LoadFailed v-else-if="status === 'failed'" test-id="reload" @reload="load" />
    <p v-else-if="items.length === 0" class="empty" tabindex="-1" data-test="no-drafts">
      下書きはありません
    </p>
    <ul v-else class="drafts">
      <li
        v-for="item in items"
        :key="item.id"
        class="draft"
        data-test="draft"
        :data-draft-id="item.id"
      >
        <RouterLink :to="editDraftPath(item.id)" class="link">
          <span class="title">{{ titleOf(item) }}</span>
          <span v-if="item.excerpt" class="excerpt">{{ item.excerpt }}</span>
          <span class="time">{{ formatSavedAt(item.updatedAt) }}</span>
        </RouterLink>
        <v-btn
          class="delete"
          variant="text"
          color="error"
          size="small"
          data-test="delete-draft"
          :aria-label="`削除：${titleOf(item)}`"
          @click="ask(item, $event)"
        >
          削除
        </v-btn>
      </li>
    </ul>

    <ConfirmDialog
      :model-value="confirming"
      message="この下書きを削除しますか？ 元には戻せません"
      confirm-label="削除する"
      danger
      :loading="removing"
      @update:model-value="cancel"
      @confirm="remove"
    />
  </div>
</template>

<style scoped>
.empty {
  margin: 0;
  padding: 32px 16px;
  text-align: center;
}
.drafts {
  margin: 0;
  padding: 0;
  list-style: none;
}
.draft {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.link {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 12px 0 12px 16px;
  color: inherit;
  text-decoration: none;
  overflow-wrap: anywhere;
}
.title,
.excerpt {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
.title {
  font-weight: 700;
}
.excerpt,
.time {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
}
.delete {
  flex: none;
  margin: 0 8px 8px 0;
}
</style>
