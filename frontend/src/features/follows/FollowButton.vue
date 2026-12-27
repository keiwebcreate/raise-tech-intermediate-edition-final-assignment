<script setup lang="ts">
import { computed, ref } from 'vue'

import type { UserListItem } from '@/features/users/usersApi'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useFollowStore } from './followStore'

// フォローのボタン（profile.md 4.3）。人が並ぶ所では、すべてこれを使う。自分には何も出さない
const props = defineProps<{ user: UserListItem }>()

const follows = useFollowStore()
const following = computed(() => follows.isFollowing(props.user))
const label = computed(() => {
  if (following.value) return 'フォロー中'
  return props.user.followedBy ? 'フォローバック' : 'フォローする'
})

const confirming = ref(false)

// フォローはすぐ。解除は確かめてから
function press() {
  if (following.value) confirming.value = true
  else follows.set(props.user, true)
}

function unfollow() {
  confirming.value = false
  follows.set(props.user, false)
}
</script>

<template>
  <template v-if="!user.isMe">
    <!-- 同じ文字のボタンが並ぶので、読み上げには相手の名前を足す -->
    <v-btn
      class="follow"
      :class="{ following }"
      color="primary"
      :variant="following ? 'outlined' : 'flat'"
      rounded="pill"
      size="small"
      :aria-label="`${label}（@${user.username}）`"
      @click="press"
    >
      <span class="rest" data-test="follow-label">{{ label }}</span>
      <span v-if="following" class="hover">フォロー解除</span>
    </v-btn>
    <ConfirmDialog
      v-model="confirming"
      :message="`@${user.username} さんのフォローを解除しますか？`"
      confirm-label="解除する"
      danger
      @confirm="unfollow"
    />
  </template>
</template>

<style scoped>
.follow {
  flex: none;
  /* いちばん長い「フォローバック」に合わせて、状態で幅が変わらないようにする */
  min-width: 10.5em;
}
.hover {
  display: none;
}
@media (hover: hover) {
  .follow.following:hover {
    color: rgb(var(--v-theme-error)) !important;
  }
  .follow.following:hover .rest {
    display: none;
  }
  .follow.following:hover .hover {
    display: inline;
  }
}
</style>
