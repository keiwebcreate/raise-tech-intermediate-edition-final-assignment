<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { trimContent } from '@/shared/text'
import { useCursorList } from '@/shared/useCursorList'
import CreateGroupDialog from './CreateGroupDialog.vue'
import GroupExplore from './GroupExplore.vue'
import GroupList from './GroupList.vue'
import { fetchJoinedGroups, type Group } from './groupsApi'

// グループの一覧（S-11）
type Tab = 'joined' | 'explore'

const route = useRoute()
const router = useRouter()

// ほかの画面へ移る途中は、今のタブのままにする
const tab = computed<Tab>((previous) => {
  if (route.name !== 'groups') return previous ?? 'joined'
  return route.query.tab === 'explore' ? 'explore' : 'joined'
})
// 探している言葉は URL に入れる（戻る・再読み込みでも同じ結果）。「探す」でないときは null
const query = computed(() => {
  if (route.name !== 'groups' || tab.value !== 'explore') return null
  return typeof route.query.q === 'string' ? trimContent(route.query.q) : ''
})

// 「参加中」へ行って戻っても、言葉が残るように覚える（この画面を開いている間だけ）
let remembered = ''
watch(
  query,
  (words) => {
    if (words !== null) remembered = words
  },
  { immediate: true },
)

// タブの切り替えも、打つたびに探すのも、履歴を増やさない
function show(name: Tab, words: string) {
  const q = name === 'explore' && words ? words : undefined
  void router.replace({ path: '/groups', query: { tab: name, ...(q && { q }) } })
}

const setTab = (value: unknown) => show(value as Tab, remembered)

const { items, status, loadingMore, moreError, hasMore, load, loadMore } =
  useCursorList<Group>(fetchJoinedGroups)

watch(
  tab,
  (name) => {
    if (name === 'joined') void load()
  },
  { immediate: true },
)

const creating = ref(false)
</script>

<template>
  <div>
    <div class="actions">
      <v-btn color="primary" rounded="pill" data-test="create-group" @click="creating = true">
        グループを作る
      </v-btn>
    </div>
    <v-tabs :model-value="tab" color="primary" grow @update:model-value="setTab">
      <v-tab id="groups-tab-joined" value="joined" aria-controls="groups-tabpanel">参加中</v-tab>
      <v-tab id="groups-tab-explore" value="explore" aria-controls="groups-tabpanel">探す</v-tab>
    </v-tabs>

    <!-- 中身は、選んだタブの1つだけを出す（id は同じ） -->
    <section id="groups-tabpanel" role="tabpanel" :aria-labelledby="`groups-tab-${tab}`">
      <GroupExplore
        v-if="tab === 'explore'"
        :query="query"
        @search="(words) => show('explore', words)"
      />
      <GroupList
        v-else
        :status="status"
        :items="items"
        :has-more="hasMore"
        :loading-more="loadingMore"
        :more-failed="moreError !== null"
        @reload="load"
        @more="loadMore"
      >
        <template #empty>
          <p class="mb-4">まだ参加しているグループはありません</p>
          <v-btn color="primary" data-test="go-explore" @click="setTab('explore')">
            グループを探す
          </v-btn>
        </template>
      </GroupList>
    </section>

    <CreateGroupDialog v-model="creating" />
  </div>
</template>

<style scoped>
.actions {
  display: flex;
  justify-content: flex-end;
  padding: 8px 16px;
}
</style>
