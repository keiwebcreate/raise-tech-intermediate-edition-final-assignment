<script setup lang="ts">
import { mdiAccountCircle, mdiLogout } from '@mdi/js'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'

import { useAuthStore } from '@/features/auth/authStore'
import { toApiError } from '@/shared/api/errors'
import { menuItems } from './menuItems'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

// 幅の区切りは screen-design.md 3.1（Vuetify の区切りとは数字が違う）
const { width } = useDisplay()
const isMobile = computed(() => width.value < 768)
const isDesktop = computed(() => width.value >= 1024)

const drawer = ref(false) // M-08（スマホの引き出し）
const failure = ref('')
const showFailure = ref(false)
const loggingOut = ref(false)

// 確認は出さない。失敗したら、ログイン中のまま文言を出す
async function logout() {
  if (auth.user) return // e2e が効くことの確かめ（次のコミットで戻す）
  loggingOut.value = true
  try {
    await auth.logout()
    await router.push('/login')
  } catch (error) {
    failure.value = toApiError(error).message
    showFailure.value = true
  } finally {
    loggingOut.value = false
  }
}
</script>

<template>
  <div class="layout" :class="{ mobile: isMobile, desktop: isDesktop }">
    <div v-if="!isMobile" class="side" data-test="side-menu">
      <p v-if="isDesktop" class="brand">ほんとも</p>
      <nav aria-label="メニュー">
        <RouterLink
          v-for="item in menuItems"
          :key="item.to"
          :to="item.to"
          class="item"
          :aria-label="isDesktop ? undefined : item.label"
        >
          <v-icon :icon="route.path === item.to ? item.activeIcon : item.icon" />
          <span v-if="isDesktop">{{ item.label }}</span>
        </RouterLink>
      </nav>
      <v-menu location="top">
        <template #activator="{ props }">
          <button
            v-bind="props"
            type="button"
            class="item account"
            :aria-label="
              isDesktop
                ? `${auth.user?.displayName}（アカウントのメニュー）`
                : 'アカウントのメニュー'
            "
          >
            <v-icon :icon="mdiAccountCircle" size="32" />
            <span v-if="isDesktop" class="name">{{ auth.user?.displayName }}</span>
          </button>
        </template>
        <v-card>
          <v-btn
            variant="text"
            :prepend-icon="mdiLogout"
            :loading="loggingOut"
            data-test="logout"
            @click="logout"
          >
            ログアウト
          </v-btn>
        </v-card>
      </v-menu>
    </div>

    <div class="column">
      <header v-if="isMobile || route.meta.title" class="top">
        <button
          v-if="isMobile"
          type="button"
          class="open-drawer"
          aria-label="メニューを開く"
          @click="drawer = true"
        >
          <v-icon :icon="mdiAccountCircle" size="32" />
        </button>
        <h1 v-if="route.meta.title">{{ route.meta.title }}</h1>
      </header>
      <slot />
    </div>

    <nav v-if="isMobile" class="bottom" aria-label="メニュー" data-test="bottom-menu">
      <RouterLink
        v-for="item in menuItems"
        :key="item.to"
        :to="item.to"
        class="item"
        :aria-label="item.label"
      >
        <v-icon :icon="route.path === item.to ? item.activeIcon : item.icon" />
      </RouterLink>
    </nav>

    <v-navigation-drawer v-if="isMobile" v-model="drawer" temporary aria-label="アカウント">
      <div class="profile">
        <v-icon :icon="mdiAccountCircle" size="48" />
        <p class="display-name">{{ auth.user?.displayName }}</p>
        <p class="text-medium-emphasis">@{{ auth.user?.username }}</p>
      </div>
      <template #append>
        <v-btn
          variant="text"
          block
          :prepend-icon="mdiLogout"
          :loading="loggingOut"
          data-test="logout"
          @click="logout"
        >
          ログアウト
        </v-btn>
      </template>
    </v-navigation-drawer>

    <v-snackbar v-model="showFailure">{{ failure }}</v-snackbar>
  </div>
</template>

<style scoped>
.layout {
  --line: rgba(var(--v-border-color), var(--v-border-opacity));
  display: grid;
  grid-template-columns: 72px minmax(0, 600px);
  justify-content: center;
  min-height: 100dvh;
}
.layout.desktop {
  grid-template-columns: 240px minmax(0, 600px);
}
.layout.mobile {
  grid-template-columns: minmax(0, 1fr);
}

.side {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  height: 100dvh;
  padding: 16px 8px;
}
.brand {
  margin: 0;
  padding: 0 12px 8px;
  color: rgb(var(--v-theme-primary));
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif;
  font-size: 1.5rem;
  letter-spacing: 0.15em;
}
.item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  min-height: 48px;
  padding: 0 12px;
  border-radius: 24px;
  color: inherit;
  text-decoration: none;
}
.desktop .item {
  justify-content: flex-start;
}
.item:hover {
  background: rgba(var(--v-theme-primary), 0.08);
}
.item.router-link-exact-active {
  color: rgb(var(--v-theme-primary));
  font-weight: 700;
}
/* ブラウザ初期の、灰色の四角いボタンの見た目を消す */
.account,
.open-drawer {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.open-drawer {
  display: flex;
  padding: 4px;
  border-radius: 50%;
}
.account {
  margin-top: auto; /* いちばん下に置く */
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.column {
  min-width: 0;
  background: rgb(var(--v-theme-surface));
  border-inline: 1px solid var(--line);
}
.mobile .column {
  border-inline: none;
  padding-bottom: 56px; /* 下のメニューに隠れないように */
}
.top {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
  background: rgb(var(--v-theme-surface));
}
.top h1 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
}

.bottom {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 5;
  display: flex;
  justify-content: space-around;
  padding: 4px 0;
  border-top: 1px solid var(--line);
  background: rgb(var(--v-theme-surface));
}
.bottom .item {
  min-width: 64px;
}

.profile {
  padding: 16px;
  overflow-wrap: anywhere;
}
.display-name {
  font-weight: 700;
}
</style>
