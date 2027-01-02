<script setup lang="ts">
import {
  mdiArrowLeft,
  mdiClose,
  mdiFileDocumentEditOutline,
  mdiLogout,
  mdiPencilPlusOutline,
  mdiPlus,
} from '@mdi/js'
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import ReadSuggestionDialog from '@/features/bookshelf/ReadSuggestionDialog.vue'
import { countLabel } from '@/features/notifications/notificationView'
import { useUnreadStore } from '@/features/notifications/unreadStore'
import { useComposerStore } from '@/features/posts/composerStore'
import PostDialog from '@/features/posts/PostDialog.vue'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { fetchProfile, type UserProfile } from '@/features/users/usersApi'
import { toApiError } from '@/shared/api/errors'
import { reloadPage } from '@/shared/reload'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useEveryMinute } from '@/shared/useEveryMinute'
import { useUserChangedStore } from '@/shared/userChangedStore'
import { useFabGroupStore } from './fabGroupStore'
import { menuItems, type MenuItem } from './menuItems'
import { usePageTitleStore } from './pageTitleStore'
import { useGoBack } from './useGoBack'
import { useScreenWidth } from './useScreenWidth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const snackbar = useSnackbarStore()
const userChanged = useUserChangedStore()
const composer = useComposerStore()
const pageTitle = usePageTitleStore()

const items = computed(() => menuItems(auth.user?.username ?? ''))
const sideItems = computed(() => items.value.filter((item) => !item.drawerOnly))
const bottomItems = computed(() => items.value.filter((item) => item.mobile === 'bottom'))
const drawerItems = computed(() => items.value.filter((item) => item.mobile === 'drawer'))

// 画面が決めた見出しがあれば、それを出す
const title = computed(() =>
  pageTitle.current?.path === route.path ? pageTitle.current.title : route.meta.title,
)

const goBack = useGoBack()
const { isMobile, isDesktop } = useScreenWidth()

// 自分のプロフィールはメニューから開く画面なので、スマホでは「←」でなく自分のアイコンを出す
// （引き出しが開けないと、このページからログアウトできない）
const showBack = computed(
  () => route.meta.back && !(isMobile.value && route.path === `/users/${auth.user?.username}`),
)

// 未読の通知の数。出したとき・画面を移ったとき・60秒ごとに聞く（notification.md 4.1）。
// ?tab= だけが変わっても聞かないように、path を見る
const unread = useUnreadStore()
const askUnread = () => void unread.refresh()
askUnread()
watch(() => route.path, askUnread)
useEveryMinute(askUnread)

// ベルに出す数。0 なら出さない
const unreadBadge = computed(() => {
  if (unread.count === 0) return null
  return unread.count >= 100 ? '99+' : String(unread.count)
})

// 数の印を出す項目か。出すときは、見える文字と数を読み上げから外し、読み上げだけの文字を名前にする
// （aria-label で付けると、axe の label-content-name-mismatch が、見えている「通知 3」と合わず落ちる）
const showsBadge = (item: MenuItem) => !!item.showsUnread && unreadBadge.value !== null
// 1つの文字にする（要素を分けると、名前の間に空白が入る）
const unreadName = (item: MenuItem) => `${item.label}（未読${countLabel(unread.count)}）`

// aria-label。文字を出さないときと、ベル（パソコンの幅でも「通知」と読む）に付ける。数があるときは付けない
function linkLabel(item: MenuItem, textShown: boolean) {
  if (showsBadge(item)) return undefined
  return item.showsUnread || !textShown ? item.label : undefined
}

// スマホの「＋」。出さない画面（meta.hideFab）でも、その画面が投稿先を入れていれば出し、
// そのグループに出す形で開く
const fabGroup = useFabGroupStore()
const fabTarget = computed(() =>
  fabGroup.current?.path === route.path ? fabGroup.current.group : undefined,
)

function composeFromFab() {
  composer.openNew(fabTarget.value && { group: fabTarget.value })
}

const drawer = ref(false) // M-08（スマホの引き出し）
const drawerTrigger = useTemplateRef<HTMLButtonElement>('drawerTrigger')
const loggingOut = ref(false)

function closeDrawer() {
  drawer.value = false
  drawerTrigger.value?.focus({ preventScroll: true })
}

// 引き出しのフォロー数（screen-design.md 4章）。開くたびに読み、読めるまでと失敗のときは出さない
const counts = shallowRef<UserProfile | null>(null)
let countRequest = 0

function clearCounts() {
  countRequest += 1
  counts.value = null
}

// 引き出しのアイコンは、開くたびに読むプロフィールがあれば、そちら（新しい期限の URL）を出す
const drawerIconUrl = computed(() =>
  counts.value ? counts.value.iconUrl : (auth.user?.iconUrl ?? null),
)

watch(drawer, async (open) => {
  if (!open) return
  clearCounts()
  const current = countRequest
  try {
    const me = await fetchProfile('me')
    if (current === countRequest) counts.value = me
  } catch {
    // 数を出さないだけ
  }
})

// 前の利用者の数は残さない
watch(() => auth.user?.id, clearCounts)

// 画面を移ったら、引き出しは閉じる
watch(
  () => route.fullPath,
  () => (drawer.value = false),
)

// 確認は出さない。失敗したら、ログイン中のまま文言を出す
async function logout() {
  if (loggingOut.value) return
  loggingOut.value = true
  try {
    await auth.logout()
    await router.push('/login')
  } catch (error) {
    const failure = toApiError(error)
    snackbar.show(
      (failure.status ?? 0) >= 500
        ? 'ログアウトに失敗しました。時間をおいて再度お試しください'
        : failure.message,
    )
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
          v-for="item in sideItems"
          :key="item.path"
          :to="item.to"
          class="item"
          :aria-label="linkLabel(item, isDesktop)"
        >
          <v-icon :icon="route.path === item.path ? item.activeIcon : item.icon" />
          <span v-if="isDesktop" :aria-hidden="showsBadge(item) || undefined">
            {{ item.label }}
          </span>
          <template v-if="showsBadge(item)">
            <span class="d-sr-only">{{ unreadName(item) }}</span>
            <span class="count" data-test="unread-count" aria-hidden="true">{{ unreadBadge }}</span>
          </template>
        </RouterLink>
      </nav>
      <v-btn
        v-if="isDesktop"
        color="primary"
        rounded="pill"
        size="large"
        :prepend-icon="mdiPencilPlusOutline"
        data-test="compose"
        @click="composer.openNew()"
      >
        投稿する
      </v-btn>
      <v-btn
        v-else
        class="compose-icon"
        color="primary"
        :icon="mdiPencilPlusOutline"
        aria-label="投稿する"
        data-test="compose"
        @click="composer.openNew()"
      />
      <!-- メニューの並び（nav）ではなく、「投稿する」と同じ「作る」ボタンとして下に置く -->
      <v-btn
        v-if="isDesktop"
        to="/articles/new"
        color="primary"
        variant="outlined"
        rounded="pill"
        :prepend-icon="mdiFileDocumentEditOutline"
        data-test="write-article"
      >
        記事を書く
      </v-btn>
      <v-btn
        v-else
        to="/articles/new"
        class="compose-icon"
        color="primary"
        variant="outlined"
        :icon="mdiFileDocumentEditOutline"
        aria-label="記事を書く"
        data-test="write-article"
      />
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
            <UserAvatar :icon-url="auth.user?.iconUrl ?? null" :size="32" />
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

    <!-- ownBar の画面は帯を自分で出し、スマホでは下のメニューも出さない。
         書いた文が消えないように、slot の親は幅が変わっても同じ要素にする -->
    <div class="column" :class="{ 'own-bar': route.meta.ownBar }">
      <header v-if="!route.meta.ownBar && (isMobile || title || showBack)" class="top">
        <button v-if="showBack" type="button" class="back" aria-label="戻る" @click="goBack">
          <v-icon :icon="mdiArrowLeft" />
        </button>
        <button
          v-else-if="isMobile"
          ref="drawerTrigger"
          type="button"
          class="open-drawer"
          aria-label="メニューを開く"
          @click="drawer = true"
        >
          <UserAvatar :icon-url="auth.user?.iconUrl ?? null" :size="32" />
        </button>
        <h1 v-if="title">{{ title }}</h1>
      </header>
      <!-- 別のタブで別の人に切り替わった。画面の中の「もう一度読み込む」では直らないので、ここに出す。
           書きかけの文が消えないように、押すまで読み込み直さない -->
      <v-alert
        v-if="userChanged.message"
        type="error"
        variant="tonal"
        class="ma-4"
        data-test="user-changed"
      >
        {{ userChanged.message }}
        <div class="mt-3">
          <v-btn variant="outlined" @click="reloadPage">もう一度読み込む</v-btn>
        </div>
      </v-alert>
      <slot />
    </div>

    <nav
      v-if="isMobile && !route.meta.ownBar"
      class="bottom"
      aria-label="メニュー"
      data-test="bottom-menu"
    >
      <RouterLink
        v-for="item in bottomItems"
        :key="item.path"
        :to="item.to"
        class="item"
        :aria-label="linkLabel(item, false)"
      >
        <v-icon :icon="route.path === item.path ? item.activeIcon : item.icon" />
        <template v-if="showsBadge(item)">
          <span class="d-sr-only">{{ unreadName(item) }}</span>
          <span class="count" data-test="unread-count" aria-hidden="true">{{ unreadBadge }}</span>
        </template>
      </RouterLink>
    </nav>

    <v-btn
      v-if="isMobile && (!route.meta.hideFab || fabTarget)"
      class="fab"
      color="primary"
      size="large"
      :icon="mdiPlus"
      aria-label="投稿する"
      data-test="compose-fab"
      @click="composeFromFab"
    />

    <v-navigation-drawer v-if="isMobile" v-model="drawer" temporary aria-label="アカウント">
      <div class="profile">
        <div class="drawer-head">
          <UserAvatar :icon-url="drawerIconUrl" :size="48" />
          <v-btn
            :icon="mdiClose"
            variant="text"
            size="small"
            aria-label="閉じる"
            data-test="close-drawer"
            @click="closeDrawer"
          />
        </div>
        <p class="display-name">{{ auth.user?.displayName }}</p>
        <p class="text-medium-emphasis">@{{ auth.user?.username }}</p>
        <p v-if="counts" class="counts">
          <RouterLink :to="`/users/${counts.username}/following`" @click="drawer = false">
            <b>{{ counts.followingCount }}</b> フォロー
          </RouterLink>
          <RouterLink :to="`/users/${counts.username}/followers`" @click="drawer = false">
            <b>{{ counts.followerCount }}</b> フォロワー
          </RouterLink>
        </p>
      </div>
      <nav aria-label="アカウントのメニュー" class="drawer-items">
        <!-- 今いる画面を押したときは URL が変わらないので、ここでも閉じる -->
        <RouterLink
          v-for="item in drawerItems"
          :key="item.path"
          :to="item.to"
          class="item"
          @click="drawer = false"
        >
          <v-icon :icon="route.path === item.path ? item.activeIcon : item.icon" />
          <span>{{ item.label }}</span>
        </RouterLink>
      </nav>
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

    <PostDialog />
    <ReadSuggestionDialog />
    <!-- 出すたびに作り直す。前のお知らせの時計のまま、早く消えないように -->
    <v-snackbar :key="snackbar.shown" v-model="snackbar.visible">{{ snackbar.message }}</v-snackbar>
  </div>
</template>

<style>
/* 下のメニューは固定なので、キーボードで移った所がその下に隠れないようにする
   （下のメニューがある間だけ） */
html:has(.layout.mobile .bottom) {
  scroll-padding-bottom: 72px;
}
</style>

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
  position: relative;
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
/* 未読の数（mockup.css と同じ形）。パソコンは文字の右、アイコンだけのメニューは右上に重ねる */
.count {
  position: absolute;
  top: 2px;
  left: calc(50% + 2px);
  min-width: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  font-size: 0.6875rem;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
  white-space: nowrap; /* タブレットの細いメニューで、「99+」が2行に折れないように */
}
.desktop .count {
  position: static;
  margin-left: auto;
  min-width: 20px;
  font-size: 0.75rem;
  line-height: 20px;
}
.compose-icon {
  align-self: center;
}
.fab {
  position: fixed;
  right: 16px;
  bottom: 72px; /* 下のメニューの上 */
  z-index: 5;
}

/* ブラウザ初期の、灰色の四角いボタンの見た目を消す */
.account,
.back,
.open-drawer {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.back,
.open-drawer {
  display: flex;
  flex: none;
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
  padding-bottom: 136px; /* 下のメニューと「＋」に隠れないように */
}
.mobile .column.own-bar {
  padding-bottom: 0; /* 下のメニューがない */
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
/* 長い見出し（グループ名など）は「…」で切る */
.top h1 {
  overflow: hidden;
  min-width: 0;
  margin: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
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

.drawer-items {
  padding: 0 8px;
}
.drawer-items .item {
  justify-content: flex-start;
}
.profile {
  padding: 16px;
  overflow-wrap: anywhere;
}
.drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}
.display-name {
  font-weight: 700;
}
.counts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}
.counts a {
  padding: 4px 0;
  color: inherit;
}
</style>
