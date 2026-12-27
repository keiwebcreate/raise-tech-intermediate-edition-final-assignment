<script setup lang="ts">
import { mdiHeart, mdiHeartOutline } from '@mdi/js'
import { nextTick, ref, useTemplateRef, watch, type ComponentPublicInstance } from 'vue'

import UserListDialog from '@/features/follows/UserListDialog.vue'
import type { UserListItem } from '@/features/users/usersApi'
import type { CursorPage } from '@/shared/useCursorList'

// ハートと数の見た目（like.md 4章）。投稿とコメントで使う。ハートはいいね、数はいいねした人の一覧
const props = defineProps<{
  liked: boolean
  count: number
  fetchLikers: (cursor: string | null) => Promise<CursorPage<UserListItem>>
}>()
const emit = defineEmits<{ toggle: [] }>()

const listOpen = ref(false)
const heart = useTemplateRef<ComponentPublicInstance>('heart')
const counter = useTemplateRef<ComponentPublicInstance>('counter')

// 開くボタンを Vuetify に渡していないので、閉じたあとのフォーカスは自分で戻す。
// 数が 0 になってボタンが消えていたら、ハートへ戻す
watch(listOpen, async (open) => {
  if (open) return
  await nextTick()
  const target = (counter.value ?? heart.value)?.$el as HTMLElement | undefined
  target?.focus({ preventScroll: true })
})
</script>

<template>
  <div class="likes">
    <!-- 名前は変えず、押したかどうかは aria-pressed で伝える -->
    <v-btn
      ref="heart"
      :icon="liked ? mdiHeart : mdiHeartOutline"
      :class="{ off: !liked }"
      :color="liked ? 'error' : undefined"
      variant="text"
      size="small"
      density="comfortable"
      aria-label="いいね"
      :aria-pressed="liked"
      data-test="like"
      @click="emit('toggle')"
    />
    <v-btn
      v-if="count > 0"
      ref="counter"
      class="count off"
      variant="text"
      size="small"
      density="comfortable"
      min-width="32"
      :aria-label="`${count}人がいいね。いいねしたユーザーを見る`"
      data-test="like-count"
      @click="listOpen = true"
    >
      {{ count }}
    </v-btn>
    <UserListDialog
      v-model="listOpen"
      title="いいねしたユーザー"
      empty="まだいいねはありません"
      :fetch-page="props.fetchLikers"
    />
  </div>
</template>

<style scoped>
.likes {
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
</style>
