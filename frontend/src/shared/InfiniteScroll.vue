<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef, watch } from 'vue'

// 一覧の下に置き、ここが画面に入ったら続きを読む（screen-design.md 3.5）
const props = defineProps<{ hasMore: boolean; loading: boolean; failed: boolean }>()
const emit = defineEmits<{ load: [] }>()

const sentinel = useTemplateRef<HTMLElement>('sentinel')
let observer: IntersectionObserver | null = null

function stop() {
  observer?.disconnect()
  observer = null
}

// 読み終わるたびに見張り直す。下の端が見えたままだと、知らせが1回しか来ないため
watch(
  [sentinel, () => props.loading, () => props.failed],
  ([element, loading, failed]) => {
    stop()
    if (!element || loading || failed || typeof IntersectionObserver === 'undefined') return
    observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      stop()
      emit('load')
    })
    observer.observe(element)
  },
  { flush: 'post' },
)

onBeforeUnmount(stop)
</script>

<template>
  <div v-if="hasMore" ref="sentinel" class="sentinel">
    <v-progress-circular v-if="loading" indeterminate color="primary" aria-label="読み込み中" />
    <template v-else-if="failed">
      <p role="alert" class="mb-2">読み込みに失敗しました</p>
      <v-btn variant="outlined" color="primary" @click="emit('load')">もう一度読み込む</v-btn>
    </template>
  </div>
</template>

<style scoped>
.sentinel {
  min-height: 48px;
  padding: 8px 16px;
  text-align: center;
}
</style>
