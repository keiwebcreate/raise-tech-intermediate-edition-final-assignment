import 'vuetify/styles' // Vuetify の基本の見た目
import { createVuetify } from 'vuetify'
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg' // アイコンは @mdi/js の SVG
import { ja } from 'vuetify/locale' // 部品の中の文言を日本語にする

// 色（docs/mockups/mockup.css と同じ。主の色は藍色）
const hontomo = {
  dark: false,
  colors: {
    primary: '#2B4C7E',
    'on-primary': '#FFFFFF',
    background: '#F6F7F9',
    'on-background': '#1F2430',
    surface: '#FFFFFF',
    'on-surface': '#1F2430',
    error: '#B3261E',
    success: '#2F7D5B', // リポスト済みの緑（モックアップの --open）
  },
  // 入力欄の項目名などの薄い文字。初期の濃さだと、白の上でコントラスト 4.5:1 に届かない
  variables: { 'medium-emphasis-opacity': 0.72 },
}

// テストでも同じ設定を使えるよう、作る関数として出す
export function createAppVuetify() {
  return createVuetify({
    icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
    locale: { locale: 'ja', fallback: 'ja', messages: { ja } },
    theme: { defaultTheme: 'hontomo', themes: { hontomo } },
    defaults: {
      VTextField: { variant: 'outlined', color: 'primary' },
    },
  })
}
