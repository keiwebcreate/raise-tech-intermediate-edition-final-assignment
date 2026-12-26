import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import vueDevTools from 'vite-plugin-vue-devtools'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vuetify(), // Vuetify の部品を使った分だけ本番に入れる（読み込みを軽くする）
    vueDevTools(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)), // `@/` で src を指す
    },
  },
  server: {
    host: '127.0.0.1', // 自分の PC からだけ。初期の localhost だと IPv6 だけで待つことがある
    port: 5175, // 画面のポート（前のアプリの 5173・5174 と重ならない）
    strictPort: true, // 使用中なら、勝手に番号を変えずに止める
    proxy: {
      // /api は Rails（3001）へ中継する。画面と API は同じオリジンなので CORS は要らない
      // changeOrigin を true にすると Rails の送り元の確かめで 403 になるので false
      // E2E では API_TARGET で E2E 用の Rails（3011）へ向ける（e2e/playwright.config.ts）
      '/api': { target: process.env.API_TARGET ?? 'http://127.0.0.1:3001', changeOrigin: false },
    },
  },
})
