import type { Pinia } from 'pinia'
import type { RouteLocationNormalized, RouteLocationRaw, Router } from 'vue-router'

import { identifyUser, onSessionExpired } from '@/shared/api/client'
import { useAuthStore } from './authStore'

declare module 'vue-router' {
  interface RouteMeta {
    // 書かなければ「ログインしている人だけ」。guest はログインしていない人だけ、public は誰でも
    access?: 'guest' | 'public'
    title?: string // 画面の上の帯に出す見出し
    back?: boolean // 上の帯に「←」（戻る）を出す
  }
}

// その画面を開けないときの、移る先
function redirectFor(
  to: RouteLocationNormalized,
  loggedIn: boolean,
  router: Router,
): RouteLocationRaw | null {
  const { access } = to.meta
  if (access === undefined && !loggedIn) {
    let redirect = to.fullPath
    if ('q' in to.query) {
      const query = { ...to.query }
      delete query.q
      redirect = router.resolve({ path: to.path, query, hash: to.hash }).fullPath
    }
    return { path: '/login', query: redirect === '/' ? {} : { redirect } }
  }
  if (access === 'guest' && loggedIn) return { path: '/' }
  return null
}

export function installAuthGuard(router: Router, pinia: Pinia) {
  const auth = useAuthStore(pinia)
  identifyUser(() => auth.user?.id ?? null)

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
