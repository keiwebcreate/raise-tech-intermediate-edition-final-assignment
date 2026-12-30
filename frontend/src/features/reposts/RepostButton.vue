<script setup lang="ts">
import { mdiRepeatVariant } from '@mdi/js'
import { computed, nextTick, ref, useTemplateRef, watch, type ComponentPublicInstance } from 'vue'

import UserListDialog from '@/features/follows/UserListDialog.vue'
import type { Post, PostDetail } from '@/features/posts/postsApi'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { fetchPostReposts } from './repostsApi'
import { useRepostStore } from './repostStore'

// 投稿の矢印と数（repost.md 3章・4章）。矢印はリポスト、数はリポストした人の一覧
const props = defineProps<{ post: Post | PostDetail }>()

const NOT_ALLOWED = 'メンバー限定の投稿はリポストできません'

const reposts = useRepostStore()
const snackbar = useSnackbarStore()
const reposted = computed(() => reposts.isReposted(props.post))
const count = computed(() => reposts.repostCount(props.post))
const blocked = computed(() => !props.post.canRepost)

// disabled にすると、理由が出せず、押すと下のカードへ抜けるので、ここで止める
function press() {
  if (blocked.value) return snackbar.show(NOT_ALLOWED)
  reposts.toggle(props.post)
}

const listOpen = ref(false)
const arrow = useTemplateRef<ComponentPublicInstance>('arrow')
const counter = useTemplateRef<ComponentPublicInstance>('counter')

// 閉じたあとのフォーカスは自分で戻す。数が 0 になってボタンが消えていたら、矢印へ戻す
watch(listOpen, async (open) => {
  if (open) return
  await nextTick()
  const target = (counter.value ?? arrow.value)?.$el as HTMLElement | undefined
  target?.focus({ preventScroll: true })
})
</script>

<template>
  <div class="reposts">
    <!-- 名前は変えず、押したかどうかは aria-pressed で伝える -->
    <v-btn
      ref="arrow"
      :icon="mdiRepeatVariant"
      :class="{ off: !reposted }"
      :color="reposted ? 'success' : undefined"
      variant="text"
      size="small"
      density="comfortable"
      :ripple="!blocked"
      aria-label="リポスト"
      :aria-pressed="reposted"
      :aria-disabled="blocked ? 'true' : undefined"
      :title="blocked ? NOT_ALLOWED : undefined"
      data-test="repost"
      @click="press"
    />
    <v-btn
      v-if="count > 0"
      ref="counter"
      class="count off"
      variant="text"
      size="small"
      density="comfortable"
      min-width="32"
      :aria-label="`${count}人がリポスト。リポストしたユーザーを見る`"
      data-test="repost-count"
      @click="listOpen = true"
    >
      {{ count }}
    </v-btn>
    <UserListDialog
      v-model="listOpen"
      title="リポストしたユーザー"
      empty="まだリポストはありません"
      :fetch-page="(cursor) => fetchPostReposts(props.post.id, cursor)"
    />
  </div>
</template>

<style scoped>
.reposts {
  display: flex;
  align-items: center;
}
.off {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.count {
  padding: 0 4px;
  letter-spacing: normal;
}
/* できないときは薄く出す。押せなくはしない */
[aria-disabled='true'] {
  opacity: 0.4;
}
/* キーボードの枠まで薄くならないように、フォーカスの間は絵だけを薄くする */
[aria-disabled='true']:focus-visible {
  opacity: 1;
}
[aria-disabled='true']:focus-visible :deep(.v-icon) {
  opacity: 0.4;
}
</style>
