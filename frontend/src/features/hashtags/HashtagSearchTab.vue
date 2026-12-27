<script setup lang="ts">
import { useAutoSearch } from '@/features/search/useAutoSearch'
import { useCursorList } from '@/shared/useCursorList'
import { HASHTAG_MAX_LENGTH, normalizeHashtagQuery } from './hashtagText'
import { searchHashtags, type Hashtag } from './hashtagsApi'

// 検索の画面（S-08）の「ハッシュタグ」タブ（HT-03）。言葉は呼ぶ側が URL に入れる
const props = defineProps<{ query: string | null }>()
const emit = defineEmits<{ search: [string] }>()

const TOO_LONG = `ハッシュタグは${HASHTAG_MAX_LENGTH}文字以内で入力してください`

// 続きはないが、前の言葉の遅い返事を捨てる仕組みは同じものを使う
const { items, status, load, reset } = useCursorList<Hashtag>(async () => ({
  // 手で作った URL の言葉は長いことがあるので、そろえてから送る
  ...(await searchHashtags(normalizeHashtagQuery(props.query ?? ''))),
  nextCursor: null,
}))

const { words, tooLong, onInput, onSubmit, onKeydown } = useAutoSearch({
  query: () => props.query,
  normalize: normalizeHashtagQuery,
  maxLength: HASHTAG_MAX_LENGTH,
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
        label="ハッシュタグの名前で探す"
        enterkeyhint="search"
        hide-details="auto"
        :error-messages="tooLong ? TOO_LONG : undefined"
      />
    </form>

    <!-- 長すぎる間は、前の結果を出さない -->
    <template v-if="!tooLong">
      <p v-if="status === 'idle'" class="text-center text-medium-emphasis pa-8">
        ハッシュタグを検索できます
      </p>
      <v-skeleton-loader
        v-else-if="status === 'loading'"
        type="list-item@3"
        aria-label="読み込み中"
      />
      <div v-else-if="status === 'failed'" class="text-center pa-8">
        <p role="alert" class="mb-4">読み込みに失敗しました</p>
        <v-btn color="primary" data-test="reload" @click="load">もう一度読み込む</v-btn>
      </div>
      <p
        v-else-if="items.length === 0"
        class="text-center text-medium-emphasis pa-8 none"
        role="status"
      >
        「{{ query }}」に一致するハッシュタグは見つかりませんでした
      </p>
      <!-- 投稿の数は出さない（hashtag.md 4.3） -->
      <ul v-else class="hashtags">
        <li v-for="item in items" :key="item.name" data-test="hashtag">
          <RouterLink :to="{ name: 'hashtag', params: { name: item.name } }">
            #{{ item.name }}
          </RouterLink>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.search {
  padding: 12px 16px;
}
.hashtags {
  margin: 0;
  padding: 0;
  list-style: none;
}
/* 行のどこを押しても開ける */
.hashtags a {
  display: block;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  color: rgb(var(--v-theme-primary));
  font-weight: 700;
  text-decoration: underline;
}
/* 長い言葉でも横にはみ出さない */
.hashtags a,
.none {
  overflow-wrap: anywhere;
}
</style>
