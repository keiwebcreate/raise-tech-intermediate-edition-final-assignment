<script setup lang="ts">
import { computed } from 'vue'

import { useFollowStore } from '@/features/follows/followStore'
import UserListItem from '@/features/follows/UserListItem.vue'
import { useAutoSearch } from '@/features/search/useAutoSearch'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { trimContent } from '@/shared/text'
import { useCursorList, type CursorPage } from '@/shared/useCursorList'
import { searchUsers, type UserListItem as FoundUser } from './usersApi'

// 検索の画面（S-08）の「ユーザー」タブ（US-01）。言葉は呼ぶ側が URL に入れる
const props = defineProps<{ query: string | null }>()
const emit = defineEmits<{ search: [string] }>()

const TOO_LONG = '検索する言葉は50文字以内で入力してください'
const follows = useFollowStore()

async function fetchPage(cursor: string | null): Promise<CursorPage<FoundUser>> {
  const mark = follows.mark()
  const page = await searchUsers(props.query ?? '', cursor)
  follows.learn(page.items, mark)
  if (cursor === null) return page
  // 途中で順位が変わると、同じ人がもう一度来ることがある（目印は「何件目から」）
  const shown = new Set(items.value.map((user) => user.id))
  return { ...page, items: page.items.filter((user) => !shown.has(user.id)) }
}

const { items, status, error, loadingMore, moreError, hasMore, load, loadMore, reset } =
  useCursorList<FoundUser>(fetchPage)

// 空・上限の判定と0件表示では、サーバーと同じ順で空白と先頭の @ を1つ取る
const stripOneAt = (text: string) => trimContent(trimContent(text).replace(/^[@＠]/, ''))
const displayQuery = computed(() => stripOneAt(props.query ?? ''))

const { words, tooLong, onInput, onSubmit, onKeydown } = useAutoSearch({
  query: () => props.query,
  normalize: trimContent,
  measure: stripOneAt,
  maxLength: 50,
  onSearch: (text) => emit('search', text),
  load: () => void load(),
  reset,
})
</script>

<template>
  <div>
    <form
      class="search"
      role="search"
      @input="onInput"
      @compositionend="onInput"
      @submit.prevent="onSubmit"
      @keydown.enter="onKeydown"
    >
      <v-text-field
        v-model="words"
        name="q"
        label="ユーザー名か名前で探す"
        enterkeyhint="search"
        hide-details="auto"
        :error-messages="tooLong ? TOO_LONG : undefined"
      />
    </form>

    <!-- 長すぎる間は、前の結果を出さない -->
    <template v-if="!tooLong">
      <p v-if="status === 'idle'" class="text-center text-medium-emphasis pa-8">
        ユーザー名や名前で検索できます
      </p>
      <v-skeleton-loader
        v-else-if="status === 'loading'"
        type="list-item-avatar-two-line@3"
        aria-label="読み込み中"
      />
      <div v-else-if="status === 'failed'" class="text-center pa-8">
        <p role="alert" class="mb-4" data-test="failed">
          {{ error?.fieldErrors.q ?? '検索に失敗しました' }}
        </p>
        <v-btn color="primary" data-test="retry" @click="load">もう一度試す</v-btn>
      </div>
      <p
        v-else-if="items.length === 0 && !hasMore"
        class="text-center text-medium-emphasis pa-8 none"
        role="status"
      >
        「{{ displayQuery }}」に一致するユーザーは見つかりませんでした
      </p>
      <!-- 解除しても行は消さない（押し間違えても、その場でやり直せる） -->
      <ul v-else class="users">
        <li v-for="item in items" :key="item.id" data-test="user">
          <UserListItem :user="item" />
        </li>
      </ul>
      <InfiniteScroll
        :has-more="hasMore"
        :loading="loadingMore"
        :failed="moreError !== null"
        @load="loadMore"
      />
    </template>
  </div>
</template>

<style scoped>
.search {
  padding: 12px 16px;
}
.users {
  margin: 0;
  padding: 0;
  list-style: none;
}
/* 長い言葉でも横にはみ出さない */
.none {
  overflow-wrap: anywhere;
}
</style>
