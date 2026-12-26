<script setup lang="ts">
// 付いている星の表示（1〜5）
defineProps<{ rating: number }>()
</script>

<template>
  <span class="rating" role="img" :aria-label="`星${rating}つ`">
    {{ '★'.repeat(rating) + '☆'.repeat(5 - rating) }}
  </span>
</template>

<style scoped>
.rating {
  color: #8a6100; /* 白の上で 4.5:1 以上の、濃い黄色 */
  letter-spacing: 1px;
  white-space: nowrap;
}
</style>
