<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<!-- ログイン（S-01）と新規登録（S-02）の外側。本に見立てて、左の背表紙にアプリの名前を入れる -->
<template>
  <div class="auth">
    <v-card class="book" elevation="0" border>
      <p class="spine">ほんとも</p>
      <div class="page">
        <h1 class="title">{{ title }}</h1>
        <slot />
      </div>
    </v-card>
  </div>
</template>

<style scoped>
.auth {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  padding: 24px 16px;
}

.book {
  display: flex;
  width: 100%;
  max-width: 440px;
  border-radius: 4px 12px 12px 4px;
}

.spine {
  display: flex;
  flex: 0 0 48px;
  align-items: center;
  justify-content: center;
  margin: 0; /* 縦書きの段落は、左右に余白が付くので消す */
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif;
  font-size: 1.375rem;
  letter-spacing: 0.3em;
  writing-mode: vertical-rl;
}

.page {
  flex: 1;
  min-width: 0; /* 狭い画面で、はみ出さないように */
  padding: 28px 20px;
}

.title {
  margin: 0 0 20px;
  font-size: 1.25rem;
  font-weight: 700;
}
</style>
