import { composeE2e } from './compose.ts'

const UP_URL = 'http://127.0.0.1:3011/up'

// テストの前に、E2E 用の Rails（3011）を使える状態にする
export default async function globalSetup() {
  // CI では、ワークフローが Rails を起動しておく。
  // 手元では作り直す（ログインの失敗の回数はメモリにあるので、0 に戻る）
  if (!process.env.CI) composeE2e('up', '-d', '--no-deps', '--force-recreate', 'backend-e2e')

  for (let tried = 0; tried < 90; tried += 1) {
    const response = await fetch(UP_URL).catch(() => null)
    if (response?.ok) return
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new Error(`E2E 用の Rails が起動しません（${UP_URL}）`)
}
