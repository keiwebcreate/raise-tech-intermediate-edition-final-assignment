import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'

// テストでも同じ一覧を使えるよう、別に出す
export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('@/pages/HomePage.vue') },
  // どの URL にも合わなかったときの画面（S-19）
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/pages/NotFoundPage.vue'),
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

export default router
