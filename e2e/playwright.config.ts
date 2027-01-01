import { defineConfig, devices } from '@playwright/test'
import { fileURLToPath } from 'node:url'

// E2E テスト（Playwright）の設定（detailed-design.md 8.3）。画面は、下の webServer で Playwright が起動する
const FRONTEND_DIR = fileURLToPath(new URL('../frontend/', import.meta.url))

export default defineConfig({
  testDir: './tests',
  // 1つのテスト 30秒・expect（確かめ）10秒（講義と同じ）
  timeout: 30_000,
  expect: { timeout: 10_000 },
  // 1つずつ順に流す。あとで DB を使うようになったとき、ブラウザどうしで同じ利用者の操作がぶつからないように
  fullyParallel: false,
  workers: 1,
  // やり直しは CI のときだけ（講義と同じ）。手元では 0 にして、ときどき落ちるテストを隠さない
  retries: process.env.CI ? 2 : 0,
  forbidOnly: Boolean(process.env.CI),
  // CI では github も足す（失敗したテストの場所が、PR の画面のファイルの行に出る）
  reporter: process.env.CI
    ? [['list'], ['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],

  use: {
    // 画面（本番用に作ったもの。vite preview）
    baseURL: 'http://localhost:5175',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    // 失敗したときだけ、画面の写真・動画・トレース（操作の記録）を残す（講義と同じ）
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },

  // 要件 N-02 の6つのブラウザ。npm test は chromium だけ、npm run test:all は6つすべて
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'msedge', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // Firefox の Playwright は、キャッシュの再確認を 304 のまま返す（Chrome と WebKit は 200 に見せる）。
        // 返事の状態と本文を確かめられるように、試験用ブラウザの HTTP キャッシュを切る
        launchOptions: {
          firefoxUserPrefs: {
            'browser.cache.disk.enable': false,
            'browser.cache.memory.enable': false,
          },
        },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-safari', use: { ...devices['iPhone 15'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],

  // E2E 用の Rails（3011）を起動して待つ・終わったら止める
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',

  webServer: {
    // 画面：本番用に作り、vite preview で 5175 に出す（/api の中継は開発サーバーと同じ設定が使われる）
    command: 'npm run build-only && npx vite preview --port 5175',
    cwd: FRONTEND_DIR,
    env: { API_TARGET: 'http://127.0.0.1:3011' }, // /api は E2E 用の Rails へ
    url: 'http://localhost:5175',
    reuseExistingServer: false, // 開発サーバーが動いていたら、使わずに止める
    timeout: 120_000,
  },
})
