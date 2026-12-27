<script setup lang="ts">
import { mdiAccountCircle } from '@mdi/js'

import type { UserListItem } from '@/features/users/usersApi'
import FollowButton from './FollowButton.vue'

// 人の一覧の1件（profile.md 4.5）。フォローの一覧のほか、いいねした人・ユーザー検索でも使う
defineProps<{ user: UserListItem }>()
</script>

<template>
  <div class="user">
    <RouterLink :to="`/users/${user.username}`" class="avatar" tabindex="-1" aria-hidden="true">
      <v-avatar size="40">
        <v-img v-if="user.iconUrl" :src="user.iconUrl" alt="" />
        <v-icon v-else :icon="mdiAccountCircle" size="40" />
      </v-avatar>
    </RouterLink>

    <div class="body">
      <div class="head">
        <div class="names">
          <RouterLink :to="`/users/${user.username}`" class="name">
            {{ user.displayName }}
          </RouterLink>
          <span class="muted">
            @{{ user.username }}
            <small v-if="user.followedBy" class="followed">フォローされています</small>
          </span>
        </div>
        <FollowButton :user="user" />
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
.name:hover {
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
