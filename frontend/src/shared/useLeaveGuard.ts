import { ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

// 変えたまま、アプリの中でほかの画面へ移るときに確かめる（screen-design.md T-76）。
// 画面は confirming を ConfirmDialog の v-model に、discard を「破棄する」につなぐ。
// ルートの画面（RouterView が直接出す部品）で呼ぶ
export function useLeaveGuard(needsConfirm: () => boolean) {
  const confirming = ref(false)
  let answer: ((leave: boolean) => void) | null = null

  function settle(leave: boolean) {
    answer?.(leave)
    answer = null
  }

  onBeforeRouteLeave(() => {
    settle(false) // 答えを待っている間に次の移動が来たら、前の分は「残る」
    if (!needsConfirm()) {
      confirming.value = false
      return true
    }
    confirming.value = true
    return new Promise<boolean>((resolve) => (answer = resolve))
  })

  // 「キャンセル」・Esc・外側を押して閉じたら、残る
  watch(confirming, (open) => {
    if (!open) settle(false)
  })

  function discard() {
    settle(true)
    confirming.value = false
  }

  return { confirming, discard }
}
