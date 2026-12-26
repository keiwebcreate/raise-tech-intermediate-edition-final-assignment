import {
  mdiAccount,
  mdiAccountOutline,
  mdiHome,
  mdiHomeOutline,
  mdiMagnify,
  mdiMagnifyExpand,
} from '@mdi/js'
import type { RouteLocationRaw } from 'vue-router'

export type MenuItem = {
  label: string
  to: RouteLocationRaw
  path: string // 今いる画面かを比べるパス
  mobile: 'bottom' | 'drawer' // スマホでの置き場所（下のメニューか、引き出し）
  icon: string
  activeIcon: string // 今いる画面は、塗りのアイコンにする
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
      activeIcon: mdiMagnifyExpand,
    },
    {
      label: 'プロフィール',
      to: profile,
      path: profile,
      mobile: 'drawer',
      icon: mdiAccountOutline,
      activeIcon: mdiAccount,
    },
  ]
}
