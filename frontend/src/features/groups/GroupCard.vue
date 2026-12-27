<script setup lang="ts">
import { computed } from 'vue'

import GroupMark from './GroupMark.vue'
import GroupPolicy from './GroupPolicy.vue'
import type { Group } from './groupsApi'
import { statusLabel } from './groupStatus'

// 一覧の1件（group.md 4.2）
const props = defineProps<{ group: Group }>()
const status = computed(() => statusLabel(props.group))
</script>

<template>
  <article class="card" data-test="group-card">
    <GroupMark :name="group.name" :size="48" />
    <div class="body">
      <h2 class="name">
        <!-- カードのどこを押しても移れるように、このリンクをカード全体に広げる -->
        <RouterLink :to="`/groups/${group.id}`" class="link" data-test="group-link">
          {{ group.name }}
        </RouterLink>
      </h2>
      <GroupPolicy :policy="group.joinPolicy" data-test="group-policy" />
      <p v-if="group.description" class="description" data-test="group-description">
        {{ group.description }}
      </p>
      <p class="meta">
        <span data-test="group-count">メンバー {{ group.memberCount }}人</span>
        <span v-if="status" class="status" data-test="group-status">{{ status }}</span>
      </p>
    </div>
  </article>
</template>

<style scoped>
.card {
  position: relative;
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.card:hover {
  background: rgba(var(--v-theme-primary), 0.04);
}
.body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.name {
  margin: 0;
  font-size: 1rem;
}
.link {
  text-decoration: none;
}
.link::after {
  position: absolute;
  content: '';
  inset: 0;
}
.description {
  display: -webkit-box;
  overflow: hidden;
  margin: 4px 0 0;
  font-size: 0.875rem;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  margin: 4px 0 0;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-size: 0.8125rem;
}
.status {
  padding: 0 6px;
  border-radius: 4px;
  background: rgba(var(--v-theme-primary), 0.1);
  color: rgb(var(--v-theme-primary));
  font-weight: 700;
}
</style>
