import type { Page } from '@playwright/test'

// 画面の幅で、入口のボタンが違う所に使う。区切りは、画面の useScreenWidth と同じ（768px 未満がスマホ）
export const isMobileWidth = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768
