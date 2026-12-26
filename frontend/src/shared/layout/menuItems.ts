import { mdiHome, mdiHomeOutline } from '@mdi/js'

// メニューの項目（screen-design.md 3.2）。できた画面だけを並べ、機能を作るたびに足す。
// 今いる画面は、塗りのアイコン（activeIcon）にする
export const menuItems = [{ label: 'ホーム', to: '/', icon: mdiHomeOutline, activeIcon: mdiHome }]
