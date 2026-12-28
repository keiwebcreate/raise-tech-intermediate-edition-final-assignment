import { onScopeDispose, ref, watch } from 'vue'

import { useEveryMinute } from '@/shared/useEveryMinute'
import { fetchNewCount, type TimelineTab } from './timelineApi'

// 新しい投稿の数を、60秒ごとに聞く（timeline.md 3.2）
// ready は一覧が読み込めているか（読み込み中・失敗のときは目印がなく、全部を数えてしまうので聞かない）
export function useNewPostCount(
  tab: () => TimelineTab,
  ready: () => boolean,
  since: () => string | null,
) {
  const count = ref(0)
  let generation = 0 // 読み直しを始めるたびに増やし、古い返事は捨てる

  async function ask() {
    if (!ready()) return
    const current = generation
    try {
      const found = await fetchNewCount(tab(), since())
      if (current === generation) count.value = found
    } catch {
      // 何も出さない。次の60秒でまた聞く
    }
  }

  function reset() {
    generation += 1
    count.value = 0
  }

  watch(ready, (value) => !value && reset(), { flush: 'sync' })

  useEveryMinute(() => void ask())
  onScopeDispose(reset)

  return { count }
}
