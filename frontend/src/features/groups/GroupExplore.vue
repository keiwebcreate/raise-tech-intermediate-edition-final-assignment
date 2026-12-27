<script setup lang="ts">
import { useAutoSearch } from '@/features/search/useAutoSearch'
import { trimContent } from '@/shared/text'
import { useCursorList } from '@/shared/useCursorList'
import GroupList from './GroupList.vue'
import { exploreGroups, type Group } from './groupsApi'

// グループの一覧（S-11）の「探す」タブ。言葉は呼ぶ側が URL に入れる
const props = defineProps<{ query: string | null }>()
const emit = defineEmits<{ search: [string] }>()

const TOO_LONG = '検索する言葉は50文字以内で入力してください'

const { items, status, error, loadingMore, moreError, hasMore, load, loadMore, reset } =
  useCursorList<Group>((cursor) => exploreGroups(props.query ?? '', cursor))

const { words, tooLong, onInput, onSubmit, onKeydown } = useAutoSearch({
  query: () => props.query,
  normalize: trimContent,
  maxLength: 50,
  onSearch: (text) => emit('search', text),
  load: () => void load(),
  // 言葉が空のときと、長すぎるときに呼ばれる。グループは、言葉が空なら全部を出す
  reset: () => {
    if (props.query) reset()
    else void load()
  },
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
        label="グループ名で探す"
        enterkeyhint="search"
        hide-details="auto"
        :error-messages="tooLong ? TOO_LONG : undefined"
      />
    </form>

    <!-- 長すぎる間は、前の結果を出さない -->
    <GroupList
      v-if="!tooLong"
      :status="status"
      :items="items"
      :failure="error?.fieldErrors.q"
      :has-more="hasMore"
      :loading-more="loadingMore"
      :more-failed="moreError !== null"
      @reload="load"
      @more="loadMore"
    >
      <template #empty>
        <p role="status">
          {{
            query
              ? `「${query}」に一致するグループは見つかりませんでした`
              : 'まだグループはありません'
          }}
        </p>
      </template>
    </GroupList>
  </div>
</template>

<style scoped>
.search {
  padding: 12px 16px;
}
</style>
