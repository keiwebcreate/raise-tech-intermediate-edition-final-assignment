import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, type EffectScope } from 'vue'

import * as timelineApi from '@/features/timeline/timelineApi'
import { useNewPostCount } from '@/features/timeline/useNewPostCount'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'

vi.mock('@/features/timeline/timelineApi')

const fetchCount = vi.mocked(timelineApi.fetchNewCount)

describe('useNewPostCount（新しい投稿の数）', () => {
  let scope: EffectScope
  let hidden = false

  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    hidden = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    fetchCount.mockResolvedValue(3)
  })
  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
    Reflect.deleteProperty(document, 'hidden')
  })

  function setup(initiallyReady = true, head: string | null = 'head') {
    const ready = ref(initiallyReady)
    const since = ref<string | null>(head)
    const tab = ref<timelineApi.TimelineTab>('all')
    scope = effectScope()
    const state = scope.run(() =>
      useNewPostCount(
        () => tab.value,
        () => ready.value,
        () => since.value,
      ),
    )!
    return { ...state, tab, ready, since }
  }

  const minute = () => vi.advanceTimersByTimeAsync(60_000)

  async function setHidden(value: boolean) {
    hidden = value
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
  }

  it('今のタブで聞く', async () => {
    const { tab } = setup()
    tab.value = 'following'

    await minute()

    expect(fetchCount).toHaveBeenCalledWith('following', 'head')
  })

  it('60秒ごとに、一番上より新しい数を聞く', async () => {
    const { count } = setup()
    await vi.advanceTimersByTimeAsync(59_999)
    expect(fetchCount).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)

    expect(fetchCount).toHaveBeenCalledWith('all', 'head')
    expect(count.value).toBe(3)
    await minute()
    expect(fetchCount).toHaveBeenCalledTimes(2)
  })

  it('読み込めて空だったときは、目印なしで聞く', async () => {
    setup(true, null)

    await minute()

    expect(fetchCount).toHaveBeenCalledWith('all', null)
  })

  it('読み込み中・失敗のあいだは聞かない（目印がなく、全部を数えてしまうため）', async () => {
    const { ready } = setup(false, null)

    await minute()
    await setHidden(false)

    expect(fetchCount).not.toHaveBeenCalled()
    ready.value = true
    await minute()
    expect(fetchCount).toHaveBeenCalledTimes(1)
  })

  it('隠れているあいだは聞かず、見えたらすぐ1回聞く', async () => {
    setup()
    await setHidden(true)

    await minute()
    expect(fetchCount).not.toHaveBeenCalled()

    await setHidden(false)
    expect(fetchCount).toHaveBeenCalledTimes(1)
  })

  it('失敗は何も出さず、次の60秒でまた聞く', async () => {
    fetchCount.mockResolvedValueOnce(2)
    fetchCount.mockRejectedValueOnce(new ApiError(500, 'X', NETWORK_ERROR_MESSAGE))
    const { count } = setup()

    await minute()
    await minute()

    expect(count.value).toBe(2)
    await minute()
    expect(fetchCount).toHaveBeenCalledTimes(3)
  })

  it('読み直しを始めたら0に戻し、届く前の古い数は捨てる', async () => {
    let answer!: (value: number) => void
    fetchCount.mockResolvedValueOnce(2)
    fetchCount.mockReturnValueOnce(new Promise<number>((resolve) => (answer = resolve)))
    const { count, ready } = setup()
    await minute()
    expect(count.value).toBe(2)
    await minute() // 2回目は、まだ返事がない

    ready.value = false
    expect(count.value).toBe(0)
    ready.value = true
    answer(5)
    await flushPromises()

    expect(count.value).toBe(0)
  })

  it('画面を離れたら（スコープが終わったら）聞かない', async () => {
    setup()

    scope.stop()
    await minute()
    await setHidden(false)

    expect(fetchCount).not.toHaveBeenCalled()
  })
})
