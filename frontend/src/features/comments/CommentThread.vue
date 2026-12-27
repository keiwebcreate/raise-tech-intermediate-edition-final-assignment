<script setup lang="ts">
import { computed } from 'vue'

import CommentItem from './CommentItem.vue'
import type { Comment } from './commentsApi'
import { rowsOf, type CommentList } from './commentState'
import type { Thread } from './useReplyThreads'

// 投稿へのコメント1件と、その下の返信（comment.md 4.2）。返信は1段だけ字下げする
const props = defineProps<{
  comment: Comment
  replies: CommentList
  thread: Thread | undefined // まだ開いていなければ、ない
}>()
const emit = defineEmits<{
  toggle: []
  more: []
  reload: []
  reply: [comment: Comment, button: HTMLElement]
  remove: [comment: Comment, button: HTMLElement]
}>()
defineSlots<{ after(props: { comment: Comment }): unknown }>() // 各コメントのすぐ下（返信の入力欄）

const open = computed(() => props.thread?.open ?? false)
const rows = computed(() => rowsOf(props.replies))
// 数は読んだときのもの。そのあと増えた返信を読めていれば、そちらに合わせる（開き直せなくならないように）
const count = computed(() =>
  Math.max(props.comment.threadReplyCount, props.replies.loaded.length + props.replies.own.length),
)
</script>

<template>
  <CommentItem
    :comment="comment"
    @reply="(button) => emit('reply', comment, button)"
    @remove="(button) => emit('remove', comment, button)"
  />
  <slot name="after" :comment="comment" />

  <div class="replies">
    <v-btn
      v-if="count > 0"
      class="toggle"
      variant="text"
      color="primary"
      size="small"
      :aria-expanded="open"
      data-test="toggle-replies"
      @click="emit('toggle')"
    >
      {{ open ? '返信を隠す' : `返信を表示（${count}件）` }}
    </v-btn>

    <!-- 隠しても作り直さない（書きかけの返信を残す） -->
    <div v-show="open">
      <v-skeleton-loader v-if="thread?.status === 'loading'" type="list-item-avatar-two-line" />
      <div v-else-if="thread?.status === 'failed'" class="text-center pa-3">
        <p role="alert" class="mb-2">読み込みに失敗しました</p>
        <v-btn variant="text" color="primary" data-test="reload-replies" @click="emit('reload')">
          もう一度読み込む
        </v-btn>
      </div>

      <ul v-if="rows.length > 0" class="list">
        <li v-for="row in rows" :key="row.key">
          <template v-if="row.comment">
            <CommentItem
              :comment="row.comment"
              @reply="(button) => emit('reply', row.comment!, button)"
              @remove="(button) => emit('remove', row.comment!, button)"
            />
            <slot name="after" :comment="row.comment" />
          </template>
          <!-- 続きは、ボタンを押して読む。自分が書いたものは、この下に出る -->
          <div v-else class="text-center pa-2">
            <p v-if="thread?.moreFailed" role="alert" class="mb-2">読み込みに失敗しました</p>
            <v-btn
              variant="text"
              color="primary"
              size="small"
              :loading="thread?.loadingMore"
              aria-label="返信をさらに表示"
              data-test="more-replies"
              @click="emit('more')"
            >
              さらに表示
            </v-btn>
          </div>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.replies {
  padding-left: 40px; /* アイコンの幅の分だけ、1段下げる */
}
@media (max-width: 400px) {
  .replies {
    padding-left: 24px;
  }
}
.toggle {
  margin: 4px 0;
  letter-spacing: normal;
}
.list {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
