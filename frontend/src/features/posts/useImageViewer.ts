import { nextTick, ref } from 'vue'

// 画像の大きな表示（ImageViewer.vue）を開く・閉じる
export function useImageViewer() {
  const shown = ref<number | null>(null) // 大きく表示している画像の番号

  // 開くボタンを Vuetify に渡していないので、閉じたあとのフォーカスは自分で戻す
  let returnTo: HTMLElement | null = null

  function show(index: number, event: Event) {
    returnTo = event.currentTarget as HTMLElement
    shown.value = index
  }

  async function close() {
    shown.value = null
    await nextTick()
    returnTo?.focus({ preventScroll: true })
  }

  return { shown, show, close }
}
