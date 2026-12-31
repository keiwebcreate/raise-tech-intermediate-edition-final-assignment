import { onScopeDispose } from 'vue'

// 変えたまま、タブを閉じる・読み込み直すときに確かめる（文はブラウザが決めたものが出る）。
// アプリの中で移るときは useLeaveGuard
export function useUnloadGuard(needsConfirm: () => boolean) {
  function ask(event: BeforeUnloadEvent) {
    if (needsConfirm()) event.preventDefault()
  }
  window.addEventListener('beforeunload', ask)
  onScopeDispose(() => window.removeEventListener('beforeunload', ask))
}
