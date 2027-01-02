<script setup lang="ts">
import UserAvatar from '@/features/users/UserAvatar.vue'
import type { UserListItem } from '@/features/users/usersApi'
import FollowButton from './FollowButton.vue'

// 人の一覧の1件（profile.md 4.5）。フォローの一覧のほか、いいねした人・ユーザー検索でも使う。
// 右のボタンは、slot の actions で差し替えられる（渡さなければフォローのボタン）
defineProps<{ user: UserListItem }>()
</script>

<template>
  <div class="user">
    <RouterLink :to="`/users/${user.username}`" class="avatar" tabindex="-1" aria-hidden="true">
      <UserAvatar :icon-url="user.iconUrl" :size="40" />
    </RouterLink>

    <div class="body">
      <div class="head">
        <div class="names">
          <RouterLink :to="`/users/${user.username}`" class="name">
            {{ user.displayName }}
          </RouterLink>
          <span class="muted">
            <RouterLink :to="`/users/${user.username}`" class="username">
              @{{ user.username }}
            </RouterLink>
            <small v-if="user.followedBy" class="followed">フォローされています</small>
          </span>
        </div>
        <slot name="actions">
          <FollowButton :user="user" />
        </slot>
      </div>
      <p v-if="user.bio" class="bio">{{ user.bio }}</p>
    </div>
  </div>
</template>

<style scoped>
.user {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.avatar {
  flex: none;
  align-self: flex-start;
  color: inherit;
}
.body {
  flex: 1;
  min-width: 0;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 4px 12px;
}
.names {
  display: flex;
  flex: 1 1 8em; /* 狭くて入らないときは、ボタンを下の行へ */
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.name {
  color: inherit;
  font-weight: 700;
  text-decoration: none;
}
.username {
  color: inherit;
  text-decoration: none;
}
.name:hover,
.username:hover {
  text-decoration: underline;
}
.muted {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.875rem;
}
.followed {
  display: inline-block;
  margin-left: 4px;
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(var(--v-theme-on-surface), 0.06);
}
.bio {
  overflow: hidden;
  margin: 4px 0 0;
  font-size: 0.875rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
