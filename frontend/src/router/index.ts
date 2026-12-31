import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'

// テストでも同じ一覧を使えるよう、別に出す
export const routes: RouteRecordRaw[] = [
  // meta.access を書かない画面は、ログインしている人だけが開ける（features/auth/guard.ts）
  // meta.title は、画面の上の帯に出す見出し
  {
    path: '/',
    name: 'home',
    component: () => import('@/features/timeline/TimelinePage.vue'),
    meta: { title: 'ホーム' },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/features/auth/LoginPage.vue'),
    meta: { access: 'guest' },
  },
  {
    path: '/signup',
    name: 'signup',
    component: () => import('@/features/auth/SignupPage.vue'),
    meta: { access: 'guest' },
  },
  {
    path: '/search',
    name: 'search',
    component: () => import('@/features/search/SearchPage.vue'),
    meta: { title: '検索' },
  },
  // 数字だけを本の ID とする（12abc を 12 と読まない）
  {
    path: '/books/:id(\\d+)',
    name: 'book',
    component: () => import('@/features/books/BookPage.vue'),
    meta: { title: '本', back: true },
  },
  {
    path: '/posts/:id(\\d+)',
    name: 'post',
    component: () => import('@/features/posts/PostPage.vue'),
    meta: { title: '投稿', back: true },
  },
  // 記事を書く（S-17）。帯は画面が自分で出す（meta.title を付けない）
  {
    path: '/articles/new',
    name: 'article-new',
    component: () => import('@/features/articles/ArticleNewPage.vue'),
    meta: { ownBar: true, hideFab: true },
  },
  // 記事の下書きの一覧（S-18）
  {
    path: '/articles/drafts',
    name: 'article-drafts',
    component: () => import('@/features/articles/ArticleDraftsPage.vue'),
    meta: { title: '記事の下書き', back: true },
  },
  // 下書きの続きを書く（S-17）。「記事を書く」と同じ部品にして、はじめての保存で画面を作り直さない
  {
    path: '/articles/drafts/:id(\\d+)/edit',
    name: 'article-draft-edit',
    component: () => import('@/features/articles/ArticleNewPage.vue'),
    meta: { ownBar: true, hideFab: true },
  },
  // 公開した記事の編集（S-17）
  {
    path: '/articles/:id(\\d+)/edit',
    name: 'article-edit',
    component: () => import('@/features/articles/ArticleEditPage.vue'),
    meta: { ownBar: true, hideFab: true },
  },
  // ハッシュタグの投稿一覧（S-10）。見出し（#言葉）は画面が入れる
  {
    path: '/hashtags/:name',
    name: 'hashtag',
    component: () => import('@/features/hashtags/HashtagPage.vue'),
    meta: { back: true },
  },
  {
    // 見出しは、読んだ名前を画面が入れる（shared/layout/pageTitleStore.ts）
    path: '/users/:username',
    name: 'profile',
    component: () => import('@/features/users/ProfilePage.vue'),
    meta: { back: true },
  },
  // フォロー・フォロワーの一覧（S-07）。見出し（@ユーザー名）は画面が入れる
  {
    path: '/users/:username/:list(following|followers)',
    name: 'follow-list',
    component: () => import('@/features/follows/FollowListPage.vue'),
    meta: { back: true },
  },
  // プロフィールの編集（S-06。メニューの「設定」）
  {
    path: '/settings/profile',
    name: 'profile-edit',
    component: () => import('@/features/users/ProfileEditPage.vue'),
    meta: { title: 'プロフィールの編集' },
  },
  // 退会（S-16。入口は S-06 のいちばん下）
  {
    path: '/settings/account',
    name: 'account-deletion',
    component: () => import('@/features/auth/AccountDeletionPage.vue'),
    meta: { title: '退会', back: true },
  },
  // グループの一覧（S-11）
  {
    path: '/groups',
    name: 'groups',
    component: () => import('@/features/groups/GroupsPage.vue'),
    meta: { title: 'グループ' },
  },
  // グループのページ（S-12）。見出し（グループ名）は画面が入れる。
  // 「＋」は、画面がこのグループの投稿先を入れたとき（管理者・メンバー）だけ出す（fabGroupStore）。
  // ふつうの「＋」は出さない（グループに書いたつもりの文が、全員に見えるのを防ぐ）
  {
    path: '/groups/:id(\\d+)',
    name: 'group',
    component: () => import('@/features/groups/GroupPage.vue'),
    meta: { back: true, hideFab: true },
  },
  // グループの設定（S-13）
  {
    path: '/groups/:id(\\d+)/settings',
    name: 'group-settings',
    component: () => import('@/features/groups/GroupSettingsPage.vue'),
    meta: { title: 'グループの設定', back: true, hideFab: true },
  },
  // 自分のイベント（S-15）
  {
    path: '/events',
    name: 'events',
    component: () => import('@/features/events/MyEventsPage.vue'),
    meta: { title: '自分のイベント' },
  },
  // 通知の一覧（S-14）
  {
    path: '/notifications',
    name: 'notifications',
    component: () => import('@/features/notifications/NotificationsPage.vue'),
    meta: { title: '通知' },
  },
  // どの URL にも合わなかったときの画面（S-19）
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/pages/NotFoundPage.vue'),
    meta: { access: 'public' },
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

export default router
