import 'vuetify/styles' // Vuetify の基本の見た目
import { createVuetify } from 'vuetify'
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg' // アイコンは @mdi/js の SVG
import { ja } from 'vuetify/locale' // 部品の中の文言を日本語にする

// テストでも同じ設定を使えるよう、作る関数として出す
export function createAppVuetify() {
  return createVuetify({
    icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
    locale: { locale: 'ja', fallback: 'ja', messages: { ja } },
    theme: { defaultTheme: 'light' },
  })
}
