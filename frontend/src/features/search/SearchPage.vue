<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BookSearchTab from '@/features/books/BookSearchTab.vue'
import HashtagSearchTab from '@/features/hashtags/HashtagSearchTab.vue'
import UserSearchTab from '@/features/users/UserSearchTab.vue'
import { trimContent } from '@/shared/text'

// 検索の画面（S-08）。ここはタブと URL だけ
const TABS = [
  { value: 'users', label: 'ユーザー' },
  { value: 'books', label: '本' },
  { value: 'hashtags', label: 'ハッシュタグ' },
] as const
type Tab = (typeof TABS)[number]['value']

const route = useRoute()
const router = useRouter()

// ほかの画面へ移る途中は、今のタブのままにする（別のタブの部品を作らない）
const tab = computed<Tab>((previous) =>
  route.name !== 'search'
    ? (previous ?? 'books')
    : (TABS.find((item) => item.value === route.query.tab)?.value ?? 'books'),
)
// 探している言葉は URL に入れる（戻る・再読み込みでも同じ結果）。ほかの画面へ移る途中は null
const query = computed(() => {
  if (route.name !== 'search') return null
  return typeof route.query.q === 'string' ? trimContent(route.query.q) : ''
})

// 言葉は、タブごとに別々に覚える（この画面を開いている間だけ）
const remembered = new Map<Tab, string>()
watch(
  [tab, query],
  ([name, words]) => {
    if (words !== null) remembered.set(name, words)
  },
  { immediate: true },
)

const location = (name: Tab, words: string | undefined) => ({
  path: '/search',
  query: words ? { tab: name, q: words } : { tab: name },
})

// タブの切り替えは履歴を増やさない
function setTab(value: unknown) {
  const next = value as Tab
  void router.replace(location(next, remembered.get(next)))
}

// ユーザーとハッシュタグは打つたびに探すので、履歴を増やさない（「戻る」1回で、探す前の画面へ）
function searchAsTyped(name: Tab, words: string) {
  void router.replace(location(name, words))
}

function searchBooks(words: string) {
  void router.push(location('books', words))
}
</script>

<template>
  <div>
    <v-tabs :model-value="tab" color="primary" grow @update:model-value="setTab">
      <v-tab
        v-for="item in TABS"
        :id="`search-tab-${item.value}`"
        :key="item.value"
        :value="item.value"
        aria-controls="search-tabpanel"
      >
        {{ item.label }}
      </v-tab>
    </v-tabs>

    <!-- 中身は、選んだタブの1つだけを出す（id は同じ）。
         本のタブは、離れても残す（検索の返事を待つ間に往復しても、同じ検索を送り直さないように） -->
    <section id="search-tabpanel" role="tabpanel" :aria-labelledby="`search-tab-${tab}`">
      <KeepAlive include="BookSearchTab">
        <UserSearchTab
          v-if="tab === 'users'"
          :query="query"
          @search="(words) => searchAsTyped('users', words)"
        />
        <HashtagSearchTab
          v-else-if="tab === 'hashtags'"
          :query="query"
          @search="(words) => searchAsTyped('hashtags', words)"
        />
        <BookSearchTab v-else :query="query" @search="searchBooks" />
      </KeepAlive>
    </section>
  </div>
</template>
