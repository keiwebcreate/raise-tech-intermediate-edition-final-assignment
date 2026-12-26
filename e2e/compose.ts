import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))

// E2E 用の Rails を、compose.yaml の backend-e2e で操作する（手元だけ）。
// DB のパスワードは、ユーザー環境変数 HONTOMO_DATABASE_PASSWORD が要る
export function composeE2e(...args: string[]) {
  execFileSync('docker', ['compose', '--profile', 'e2e', ...args], { cwd: ROOT, stdio: 'inherit' })
}
