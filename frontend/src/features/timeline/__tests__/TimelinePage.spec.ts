import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitPostEvent } from '@/features/posts/postEvents'
import * as timelineApi from '@/features/timeline/timelineApi'
import type { TimelineItem } from '@/features/timeline/timelineApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { post } from '../../posts/__tests__/fixtures'

vi.mock('@/features/posts/postsApi')
vi.mock('@/features/timeline/timelineApi')

const fetchTimeline = vi.mocked(timelineApi.fetchTimeline)
const fetchCount = vi.mocked(timelineApi.fetchNewCount)

const item = (id: number, content = `投稿${id}`): TimelineItem => ({
  kind: 'post',
  post: post({ id, content }),
})
const page = (
  items: TimelineItem[],
  values: Partial<CursorPage<TimelineItem>> = {},
): CursorPage<TimelineItem> => ({ items, nextCursor: null, headCursor: 'head', ...values })

const failure = new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE)

describe('TimelinePage（S-03 の「すべて」）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    fetchTimeline.mockResolvedValue(page([item(2), item(1)]))
    fetchCount.mockResolvedValue(0)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const contents = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
    wrapper.findAll('[data-test="content"]').map((found) => found.text())
  const minute = async () => {
    await vi.advanceTimersByTimeAsync(60_000)
    await flushPromises()
  }

  it('投稿を新しい順に出し、空の文言は出さない', async () => {
    const { wrapper } = await mountScreen('/')

    expect(fetchTimeline).toHaveBeenCalledWith(null)
    expect(contents(wrapper)).toEqual(['投稿2', '投稿1'])
    expect(wrapper.text()).not.toContain('まだ投稿がありません')
  })

  it('投稿がなければ「まだ投稿がありません」', async () => {
    fetchTimeline.mockResolvedValue(page([], { headCursor: null }))

    const { wrapper } = await mountScreen('/')

    expect(wrapper.text()).toContain('まだ投稿がありません')
  })

  it('読み込みの失敗は、文言と「もう一度読み込む」', async () => {
    fetchTimeline.mockRejectedValueOnce(failure)

    const { wrapper } = await mountScreen('/')
    expect(wrapper.text()).toContain('読み込みに失敗しました')
    await click('[data-test="reload"]')

    expect(contents(wrapper)).toEqual(['投稿2', '投稿1'])
  })

  it.each([
    ['パソコン', 1280, true],
    ['タブレット', 900, false],
    ['スマホ', 375, false],
  ])('%sの幅：上の入力欄は %s', async (_name, width, shown) => {
    vi.stubGlobal('innerWidth', width)

    const { wrapper } = await mountScreen('/')

    expect(wrapper.find('textarea[name="content"]').exists()).toBe(shown)
  })

  describe('投稿の知らせ', () => {
    it('作った投稿は一番上に足す（同じ投稿は重ねない）', async () => {
      const { wrapper } = await mountScreen('/')

      emitPostEvent({ type: 'created', post: post({ id: 3, content: '新しい' }) })
      emitPostEvent({ type: 'created', post: post({ id: 3, content: '新しい' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['新しい', '投稿2', '投稿1'])
      expect(fetchTimeline).toHaveBeenCalledTimes(1)
    })

    it('足しても、新しい投稿を数える目印は動かさない', async () => {
      await mountScreen('/')

      emitPostEvent({ type: 'created', post: post({ id: 3 }) })
      await minute()

      expect(fetchCount).toHaveBeenCalledWith('head')
    })

    it('読み込みに失敗しているときに作ったら、読み直す', async () => {
      fetchTimeline.mockRejectedValueOnce(failure)
      const { wrapper } = await mountScreen('/')

      emitPostEvent({ type: 'created', post: post({ id: 3 }) })
      await flushPromises()

      expect(fetchTimeline).toHaveBeenCalledTimes(2)
      expect(contents(wrapper)).toEqual(['投稿2', '投稿1'])
    })

    it('直した投稿は入れ替え、消した投稿は外す', async () => {
      const { wrapper } = await mountScreen('/')

      emitPostEvent({ type: 'updated', post: post({ id: 1, content: '直した' }) })
      emitPostEvent({ type: 'deleted', id: 2 })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['直した'])
    })

    it('全部消しても、続きがあるあいだは空の文言を出さない', async () => {
      fetchTimeline.mockResolvedValueOnce(page([item(2)], { nextCursor: 'next' }))
      const { wrapper } = await mountScreen('/')

      emitPostEvent({ type: 'deleted', id: 2 })
      await flushPromises()

      expect(wrapper.text()).not.toContain('まだ投稿がありません')
    })
  })

  describe('新しい投稿', () => {
    const button = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
      wrapper.find('[data-test="new-posts"]')

    it.each([
      [3, '新しい投稿 3件'],
      [100, '新しい投稿 100件以上'],
    ])('%i 件は「%s」', async (count, label) => {
      fetchCount.mockResolvedValue(count)
      const { wrapper } = await mountScreen('/')
      expect(button(wrapper).exists()).toBe(false)

      await minute()

      expect(button(wrapper).text()).toContain(label)
    })

    it('押すと読み直して一番上へ。数は消える', async () => {
      fetchCount.mockResolvedValue(1)
      const scroll = vi.fn<(options: ScrollToOptions) => void>()
      vi.stubGlobal('scrollTo', scroll)
      const { wrapper } = await mountScreen('/')
      await minute()
      fetchTimeline.mockResolvedValue(page([item(3), item(2), item(1)]))

      await click('[data-test="new-posts"]')

      expect(contents(wrapper)).toEqual(['投稿3', '投稿2', '投稿1'])
      expect(scroll).toHaveBeenCalledWith({ top: 0 })
      expect(button(wrapper).exists()).toBe(false)
    })
  })
})
