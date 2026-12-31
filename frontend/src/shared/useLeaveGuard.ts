import { ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'

// 変えたまま、アプリの中でほかの画面へ移るときに確かめる（screen-design.md T-76）。
// 画面は confirming を ConfirmDialog の v-model に、discard を「破棄する」につなぐ。
// RouterView が出す画面か、その中の部品で呼ぶ。
// onUpdate を付けると、同じ画面のまま URL が変わるとき（?group= や記事の番号）も確かめる。
// 付けなければ確かめない（タブを ?tab= で切り替える画面があるため）
export function useLeaveGuard(needsConfirm: () => boolean, options?: { onUpdate?: boolean }) {
  const confirming = ref(false)
  let answer: ((leave: boolean) => void) | null = null

  function settle(leave: boolean) {
    answer?.(leave)
    answer = null
  }

  function ask() {
    settle(false) // 答えを待っている間に次の移動が来たら、前の分は「残る」
    if (!needsConfirm()) {
      confirming.value = false
      return true
    }
    confirming.value = true
    return new Promise<boolean>((resolve) => (answer = resolve))
  }

  onBeforeRouteLeave(ask)
  if (options?.onUpdate) onBeforeRouteUpdate(ask)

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
