import {
  mdiAccount,
  mdiAccountGroup,
  mdiAccountGroupOutline,
  mdiAccountOutline,
  mdiBell,
  mdiBellOutline,
  mdiCalendar,
  mdiCalendarOutline,
  mdiCog,
  mdiCogOutline,
  mdiFileDocumentEdit,
  mdiFileDocumentEditOutline,
  mdiFileDocumentMultiple,
  mdiFileDocumentMultipleOutline,
  mdiHome,
  mdiHomeOutline,
  mdiMagnify,
} from '@mdi/js'
import type { RouteLocationRaw } from 'vue-router'

// MDI には塗りの虫めがねがないので、mdiMagnify のレンズの穴を埋めた形を使う
const mdiMagnifyFilled =
  'M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11 15.41,12.59 14.44,13.73L14.71,14H15.5L20.5,19L19,20.5L14,15.5V14.71L13.73,14.44C12.59,15.41 11.11,16 9.5,16A6.5,6.5 0 0,1 3,9.5A6.5,6.5 0 0,1 9.5,3Z'

export type MenuItem = {
  label: string
  to: RouteLocationRaw
  path: string // 今いる画面かを比べるパス
  mobile: 'bottom' | 'drawer' // スマホでの置き場所（下のメニューか、引き出し）
  icon: string
  activeIcon: string // 今いる画面は、塗りのアイコンにする
  showsUnread?: boolean // 未読の通知の数を出す
  drawerOnly?: boolean // スマホの引き出しだけに出す（左のメニューには、専用のボタンがある）
}

// メニューの項目（screen-design.md 3.2）。できた画面だけを並べ、機能を作るたびに足す
export function menuItems(username: string): MenuItem[] {
  const profile = `/users/${username}`
  return [
    {
      label: 'ホーム',
      to: '/',
      path: '/',
      mobile: 'bottom',
      icon: mdiHomeOutline,
      activeIcon: mdiHome,
    },
    {
      label: '検索',
      to: { path: '/search', query: { tab: 'books' } },
      path: '/search',
      mobile: 'bottom',
      icon: mdiMagnify,
      activeIcon: mdiMagnifyFilled,
    },
    {
      label: 'グループ',
      to: { path: '/groups', query: { tab: 'joined' } },
      path: '/groups',
      mobile: 'bottom',
      icon: mdiAccountGroupOutline,
      activeIcon: mdiAccountGroup,
    },
    {
      label: '通知',
      to: '/notifications',
      path: '/notifications',
      mobile: 'bottom',
      icon: mdiBellOutline,
      activeIcon: mdiBell,
      showsUnread: true,
    },
    {
      label: 'イベント',
      to: { path: '/events', query: { tab: 'upcoming' } },
      path: '/events',
      mobile: 'drawer',
      icon: mdiCalendarOutline,
      activeIcon: mdiCalendar,
    },
    {
      label: 'プロフィール',
      to: profile,
      path: profile,
      mobile: 'drawer',
      icon: mdiAccountOutline,
      activeIcon: mdiAccount,
    },
    {
      label: '記事を書く',
      to: '/articles/new',
      path: '/articles/new',
      mobile: 'drawer',
      drawerOnly: true,
      icon: mdiFileDocumentEditOutline,
      activeIcon: mdiFileDocumentEdit,
    },
    {
      label: '記事の下書き',
      to: '/articles/drafts',
      path: '/articles/drafts',
      mobile: 'drawer',
      icon: mdiFileDocumentMultipleOutline,
      activeIcon: mdiFileDocumentMultiple,
    },
    {
      label: '設定',
      to: '/settings/profile',
      path: '/settings/profile',
      mobile: 'drawer',
      icon: mdiCogOutline,
      activeIcon: mdiCog,
    },
  ]
}
