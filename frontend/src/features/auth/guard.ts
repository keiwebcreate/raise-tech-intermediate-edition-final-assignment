import type { Pinia } from 'pinia'
import type { RouteLocationNormalized, RouteLocationRaw, Router } from 'vue-router'

import { identifyUser, onSessionExpired, onUserChanged } from '@/shared/api/client'
import { useUserChangedStore } from '@/shared/userChangedStore'
import { useAuthStore } from './authStore'

declare module 'vue-router' {
  interface RouteMeta {
    // 書かなければ「ログインしている人だけ」。guest はログインしていない人だけ、public は誰でも
    access?: 'guest' | 'public'
    title?: string // 画面の上の帯に出す見出し
    back?: boolean // 上の帯に「←」（戻る）を出す
    hideFab?: boolean // スマホの右下の「＋」を出さない（画面が投稿先を入れたときは出す。fabGroupStore）
    ownBar?: boolean // 上の帯を画面が自分で出す。スマホではメニューも出さない
  }
}

// ログインのあとに戻る URL。次に入る人に見せないように、検索の言葉（q）だけを外す
function redirectPath(to: RouteLocationNormalized, router: Router): string {
  if (!('q' in to.query)) return to.fullPath
  const query = { ...to.query }
  delete query.q
  return router.resolve({ path: to.path, query, hash: to.hash }).fullPath
}

// その画面を開けないときの、移る先
function redirectFor(
  to: RouteLocationNormalized,
  loggedIn: boolean,
  router: Router,
): RouteLocationRaw | null {
  const { access } = to.meta
  if (access === undefined && !loggedIn) {
    const redirect = redirectPath(to, router)
    return { path: '/login', query: redirect === '/' ? {} : { redirect } }
  }
  if (access === 'guest' && loggedIn) return { path: '/' }
  return null
}

export function installAuthGuard(router: Router, pinia: Pinia) {
  const auth = useAuthStore(pinia)
  identifyUser(() => auth.user?.id ?? null)
  onUserChanged(useUserChangedStore(pinia).show)

  async function leaveIfNotAllowed() {
    const target = redirectFor(router.currentRoute.value, auth.user !== null, router)
    if (target) await router.replace(target)
  }

  router.beforeEach(async (to) => {
    await auth.ensureChecked()
    // 確かめに失敗したときは移さない（App.vue が「もう一度読み込む」を出す）
    if (auth.status !== 'ready') return true
    return redirectFor(to, auth.user !== null, router) ?? true
  })

  onSessionExpired(() => {
    if (!auth.user) return // この画面でログイン中だった人にだけ知らせる
    auth.expire()
    void leaveIfNotAllowed()
  })

  // 「戻る」で、ブラウザが凍らせておいた画面が戻ったら、ログインしているかを確かめ直す
  async function onPageShow(event: PageTransitionEvent) {
    if (!event.persisted) return
    await auth.recheck()
    if (auth.status === 'ready') await leaveIfNotAllowed()
  }
  window.addEventListener('pageshow', onPageShow)
  return () => window.removeEventListener('pageshow', onPageShow)
}
