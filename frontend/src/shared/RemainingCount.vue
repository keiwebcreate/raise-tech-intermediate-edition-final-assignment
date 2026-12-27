<script setup lang="ts">
// 入力中の残りの文字数（N-05）。20文字以下で色を変え、超えたら赤
defineProps<{ remaining: number }>()
</script>

<template>
  <span
    class="remaining"
    data-test="remaining"
    :class="{ warning: remaining >= 0 && remaining <= 20, over: remaining < 0 }"
  >
    残り {{ remaining }}
  </span>
</template>

<style scoped>
.remaining {
  font-size: 0.8125rem;
}
.remaining.warning {
  color: #8a6100;
  font-weight: 700;
}
.remaining.over {
  color: rgb(var(--v-theme-error));
  font-weight: 700;
}
</style>
