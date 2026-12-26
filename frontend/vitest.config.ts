import { fileURLToPath } from 'node:url'
import { mergeConfig, defineConfig, configDefaults } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom', // ブラウザの代わりに jsdom で画面を描く
      exclude: [...configDefaults.exclude, 'e2e/**'], // E2E（Playwright）は Vitest では流さない
      root: fileURLToPath(new URL('./', import.meta.url)),
      server: { deps: { inline: ['vuetify'] } }, // Vuetify の部品をテストで描くのに必要
      coverage: { provider: 'v8', include: ['src/**/*.{ts,vue}'] }, // カバレッジの対象
    },
  }),
)
