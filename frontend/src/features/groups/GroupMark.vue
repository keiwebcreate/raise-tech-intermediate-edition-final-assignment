<script setup lang="ts">
// グループの印。名前の頭の1文字（絵文字も1文字）を丸に入れる飾り
defineProps<{ name: string; size: number }>()
</script>

<template>
  <span class="mark" aria-hidden="true" :style="{ '--size': `${size}px` }">{{ [...name][0] }}</span>
</template>

<style scoped>
.mark {
  display: grid;
  flex: none;
  place-items: center;
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  font-size: calc(var(--size) * 0.45);
  font-weight: 700;
  line-height: 1;
}
</style>
