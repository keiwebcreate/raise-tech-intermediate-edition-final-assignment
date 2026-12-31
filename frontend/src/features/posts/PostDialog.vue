<script setup lang="ts">
import { mdiArrowRight, mdiClose } from '@mdi/js'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { useRouter } from 'vue-router'

import { newArticleLink } from '@/features/articles/articleLinks'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useComposerStore } from './composerStore'
import PostForm from './PostForm.vue'

// 投稿・編集のモーダル（M-01）。composerStore の target があるあいだ開く。スマホは全画面
const composer = useComposerStore()
const router = useRouter()
const { isMobile } = useScreenWidth()
const form = useTemplateRef<InstanceType<typeof PostForm>>('postForm')
const confirming = ref(false)
const toArticle = ref(false) // 確認で「破棄する」を押したあと、記事を書く画面へ移る

// 投稿の種類。新しい投稿だけで選べて、開くたびに下書きの kind（なければ「ふつう」）から
const KINDS = [
  { value: 'normal', label: 'ふつう' },
  { value: 'event', label: 'イベント' },
] as const
const kind = ref<'normal' | 'event'>('normal')

const editing = computed(() =>
  composer.target?.mode === 'edit' ? composer.target.post : undefined,
)
const draft = computed(() => (composer.target?.mode === 'create' ? composer.target : undefined))

// 開くたびに入力欄を作り直す（開いたまま中身が差し替わっても、前の書きかけを混ぜない）
const opened = ref(0)

watch(
  () => composer.target,
  () => {
    opened.value += 1
    confirming.value = false
    toArticle.value = false
    kind.value = draft.value?.kind ?? 'normal'
  },
)

// 送っているあいだは閉じない。書きかけがあれば確かめる
function requestClose() {
  if (form.value?.submitting) return
  toArticle.value = false // 記事へ移るのをやめたあとの「×」で、記事へ移らない
  if (form.value?.dirty) confirming.value = true
  else composer.close()
}

// 「記事」は種類の切り替えではなく、専用の画面への移動。引き継ぐのは出す場所だけ
function requestArticle() {
  if (form.value?.submitting) return
  if (form.value?.dirty) {
    toArticle.value = true
    confirming.value = true
  } else openArticle()
}

function openArticle() {
  // 閉じると入力欄がなくなるので、先に読む。外れたグループも引き継いで、記事の画面でも知らせる
  const groupId = form.value?.place?.id ?? form.value?.droppedGroupId
  composer.close()
  void router.push(newArticleLink(groupId))
}

function discard() {
  const article = toArticle.value
  toArticle.value = false
  confirming.value = false
  if (article) openArticle()
  else composer.close()
}

// 「記事」から出した確認を「キャンセル」や Esc で閉じたら、押したボタンへ戻す
const articleButton = useTemplateRef<ComponentPublicInstance>('articleButton')
watch(confirming, async (open) => {
  if (open || !toArticle.value) return
  toArticle.value = false
  await nextTick()
  ;(articleButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
})
</script>

<template>
  <v-dialog
    :model-value="composer.target !== null"
    :fullscreen="isMobile"
    max-width="600"
    scrollable
    :aria-label="editing ? '投稿の編集' : '新しい投稿'"
    @update:model-value="(value) => !value && requestClose()"
  >
    <v-card v-if="composer.target">
      <div class="head">
        <v-btn
          :icon="mdiClose"
          variant="text"
          aria-label="閉じる"
          data-test="close"
          @click="requestClose"
        />
        <div v-if="draft" class="kinds" role="group" aria-label="投稿の種類">
          <v-btn
            v-for="item in KINDS"
            :key="item.value"
            rounded="pill"
            size="small"
            color="primary"
            :variant="kind === item.value ? 'flat' : 'outlined'"
            :aria-pressed="kind === item.value"
            :data-test="`kind-${item.value}`"
            :disabled="form?.submitting"
            @click="kind = item.value"
          >
            {{ item.label }}
          </v-btn>
          <v-btn
            ref="articleButton"
            rounded="pill"
            size="small"
            color="primary"
            variant="outlined"
            :append-icon="mdiArrowRight"
            data-test="kind-article"
            :disabled="form?.submitting"
            @click="requestArticle"
          >
            記事
          </v-btn>
        </div>
      </div>
      <v-card-text>
        <PostForm
          :key="opened"
          ref="postForm"
          :post="editing"
          :initial-book="draft?.book"
          :initial-content="draft?.content"
          :initial-group="draft?.group"
          :initial-event="draft?.event"
          :initial-dropped="draft?.dropped"
          :notice="draft?.notice"
          :kind="kind"
          @done="composer.close()"
        />
      </v-card-text>
    </v-card>
  </v-dialog>

  <ConfirmDialog
    v-model="confirming"
    message="編集内容を破棄しますか？"
    confirm-label="破棄する"
    danger
    @confirm="discard"
  />
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px 0;
}
.kinds {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
/* 320px でも、3つの種類が1段に収まる間隔にする */
@media (max-width: 359px) {
  .head {
    gap: 4px;
    padding-inline: 4px;
  }
  .kinds {
    gap: 4px;
  }
}
</style>
