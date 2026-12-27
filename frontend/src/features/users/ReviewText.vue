<script setup lang="ts">
// 本棚の一覧の感想。3行まで出し、収まらないときだけ、押すと全部出る（book.md 5.6）
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

const props = defineProps<{ text: string }>()

const element = useTemplateRef<HTMLElement>('element')
const expanded = ref(false)
const overflowing = ref(false) // 3行に収まらないか
const canToggle = computed(() => overflowing.value || expanded.value)

// 全部出している間は測れないので、3行にしているときだけ測る
function measure() {
  const target = element.value
  if (target && !expanded.value) overflowing.value = target.scrollHeight > target.clientHeight
}

function toggle() {
  if (canToggle.value) expanded.value = !expanded.value
}

let observer: ResizeObserver | null = null

onMounted(() => {
  measure()
  // 画面の幅が変わると、行の数が変わる
  if (element.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(element.value)
  }
})
onBeforeUnmount(() => observer?.disconnect())
watch([() => props.text, expanded], measure, { flush: 'post' })
</script>

<template>
  <p
    ref="element"
    class="review"
    data-test="review"
    :class="{ clamped: !expanded }"
    :role="canToggle ? 'button' : undefined"
    :tabindex="canToggle ? 0 : undefined"
    :aria-expanded="canToggle ? expanded : undefined"
    @click="toggle"
    @keydown.enter.prevent="toggle"
    @keydown.space.prevent="toggle"
  >
    {{ text }}
  </p>
</template>

<style scoped>
.review {
  margin: 4px 0 0;
  font-size: 0.875rem;
  white-space: pre-wrap;
}
.review[role='button'] {
  cursor: pointer;
}
.review.clamped {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
</style>
