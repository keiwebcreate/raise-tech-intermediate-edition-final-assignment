<script setup lang="ts">
// 星の入力（1〜5）。ふつうのラジオボタンなので、矢印キーでも選べる
defineProps<{ error?: string }>()
const rating = defineModel<number | null>({ required: true })
const STARS = [1, 2, 3, 4, 5]
</script>

<template>
  <fieldset class="stars">
    <legend>星</legend>
    <div class="row">
      <div class="five">
        <label v-for="star in STARS" :key="star" class="star">
          <input
            type="radio"
            name="rating"
            class="d-sr-only"
            :value="star"
            :checked="rating === star"
            @change="rating = star"
          />
          <span class="d-sr-only">星{{ star }}</span>
          <span class="mark" aria-hidden="true">{{ rating && star <= rating ? '★' : '☆' }}</span>
        </label>
      </div>
      <button
        v-if="rating"
        type="button"
        class="clear"
        data-test="clear-rating"
        @click="rating = null"
      >
        星を消す
      </button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </fieldset>
</template>

<style scoped>
.stars {
  margin: 0 0 16px;
  padding: 0;
  border: 0;
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}
/* 星5つは横1列のまま（320px でも5つ目が次の行に落ちない幅にする） */
.five {
  display: flex;
}
.star {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  cursor: pointer;
}
.star:has(:focus-visible) {
  outline: 2px solid rgb(var(--v-theme-primary));
}
.mark {
  color: #8a6100; /* 白の上で 4.5:1 以上の、濃い黄色 */
  font-size: 1.75rem;
  line-height: 1;
}
.clear {
  margin-left: 8px;
  padding: 8px;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-primary));
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.error {
  margin: 4px 0 0;
  color: rgb(var(--v-theme-error));
  font-size: 0.75rem;
}
</style>
