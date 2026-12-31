<script setup lang="ts">
import { mdiChevronLeft, mdiChevronRight, mdiClose } from '@mdi/js'
import { computed, nextTick, onUnmounted, ref, useTemplateRef, watch } from 'vue'

import type { Media } from './postsApi'

// 画像の大きな表示（post.md 4.2、screen-design T-30）。index の画像があれば開く。
// ← → で移り、× と Esc で閉じる
const props = defineProps<{ media: Media[]; index: number | null }>()
const emit = defineEmits<{ move: [index: number]; close: [] }>()

const current = computed(() => (props.index === null ? undefined : props.media[props.index]))
// 開いている間に画像が減って、番号が並びの外になったら閉じる（中身のない全画面を出さない）
watch(
  () => props.index !== null && current.value === undefined,
  (lost) => {
    if (lost) emit('close')
  },
  { immediate: true },
)
const hasPrevious = computed(() => (props.index ?? 0) > 0)
const hasNext = computed(() => props.index !== null && props.index < props.media.length - 1)

const broken = ref(false)
watch(
  () => current.value?.url,
  () => (broken.value = false),
)

function move(step: -1 | 1) {
  if (props.index === null) return
  if (step === -1 ? hasPrevious.value : hasNext.value) emit('move', props.index + step)
}

// 端に着くと、押した矢印は消える。キーボードの操作の位置がなくならないように、もう片方の矢印へ移す
const viewer = useTemplateRef<HTMLElement>('viewer')
const arrow = (name: 'previous' | 'next') =>
  viewer.value?.querySelector<HTMLElement>(`[data-test="${name}-image"]`)
watch(
  () => props.index,
  async () => {
    // ここはまだ描き直す前なので、消える矢印が残っている
    const leaving = !hasNext.value ? 'next' : !hasPrevious.value ? 'previous' : null
    if (!leaving || !arrow(leaving) || document.activeElement !== arrow(leaving)) return
    await nextTick()
    arrow(leaving === 'next' ? 'previous' : 'next')?.focus()
  },
)

// ダイアログの中のどこにフォーカスがあっても効くように、開いている間は window で聞く
function onKey(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') move(-1)
  if (event.key === 'ArrowRight') move(1)
}
watch(
  () => props.index !== null,
  (open) => {
    if (open) window.addEventListener('keydown', onKey)
    else window.removeEventListener('keydown', onKey)
  },
)
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <v-dialog
    :model-value="current !== undefined"
    fullscreen
    aria-label="画像の大きな表示"
    @update:model-value="(value) => !value && emit('close')"
  >
    <div v-if="current && index !== null" ref="viewer" class="viewer">
      <img
        v-if="!broken"
        :src="current.url"
        :alt="`画像${index + 1}`"
        class="large"
        @error="broken = true"
      />
      <p v-else class="broken">画像を表示できません</p>
      <v-btn
        :icon="mdiClose"
        class="close"
        aria-label="閉じる"
        data-test="close-viewer"
        @click="emit('close')"
      />
      <v-btn
        v-if="hasPrevious"
        :icon="mdiChevronLeft"
        class="previous"
        aria-label="前の画像"
        data-test="previous-image"
        @click="move(-1)"
      />
      <v-btn
        v-if="hasNext"
        :icon="mdiChevronRight"
        class="next"
        aria-label="次の画像"
        data-test="next-image"
        @click="move(1)"
      />
    </div>
  </v-dialog>
</template>

<style scoped>
.viewer {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: 56px 8px;
  background: #000;
}
.large {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.broken {
  color: #fff;
}
.close {
  position: absolute;
  top: 8px;
  left: 8px;
}
.previous,
.next {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
}
.previous {
  left: 8px;
}
.next {
  right: 8px;
}
</style>
