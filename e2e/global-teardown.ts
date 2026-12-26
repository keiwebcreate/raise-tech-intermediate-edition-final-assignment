import { composeE2e } from './compose.ts'

// テストのあと、手元では E2E 用の Rails だけを止める（db は止めない）
export default function globalTeardown() {
  if (!process.env.CI) composeE2e('stop', 'backend-e2e')
}
