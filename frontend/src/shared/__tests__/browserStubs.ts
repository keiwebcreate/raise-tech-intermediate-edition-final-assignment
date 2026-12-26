import { vi } from 'vitest'

// jsdom にないので、Vuetify の部品（引き出し・ダイアログなど）が使う分だけ用意する。
// 使ったテストは、後片付けで vi.unstubAllGlobals() を呼ぶ
export function stubBrowserForVuetify() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'visualViewport',
    Object.assign(new EventTarget(), { width: 1280, height: 800, offsetLeft: 0, offsetTop: 0 }),
  )
}
