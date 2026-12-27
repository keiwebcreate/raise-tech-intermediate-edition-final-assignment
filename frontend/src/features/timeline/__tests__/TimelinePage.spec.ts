import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as likeApi from '@/features/likes/likeApi'
import { emitPostEvent } from '@/features/posts/postEvents'
import * as timelineApi from '@/features/timeline/timelineApi'
import type { TimelineItem } from '@/features/timeline/timelineApi'
import * as usersApi from '@/features/users/usersApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { profile } from '../../follows/__tests__/fixtures'
import { post } from '../../posts/__tests__/fixtures'

vi.mock('@/features/likes/likeApi')
vi.mock('@/features/posts/postsApi')
vi.mock('@/features/timeline/timelineApi')
vi.mock('@/features/users/usersApi')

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

describe('TimelinePage（S-03）', () => {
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
    localStorage.clear()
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

    expect(fetchTimeline).toHaveBeenCalledWith('all', null)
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

  describe('いいね', () => {
    const hearts = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
      wrapper.findAll('[data-test="like"]').map((found) => found.attributes('aria-pressed'))

    it('読み直した一覧の値で、ハートを上書きする', async () => {
      vi.mocked(likeApi.likePost).mockResolvedValue({ liked: true, likeCount: 1 })
      const { wrapper } = await mountScreen('/')
      await click('[data-test="like"]')
      expect(hearts(wrapper)[0]).toBe('true')

      // 押したあとに読み直す。別の端末で取り消していた
      await click('#timeline-tab-all')

      expect(hearts(wrapper)[0]).toBe('false')
    })

    it('読み始めたあとに押した分は、届いた一覧で上書きしない', async () => {
      vi.mocked(likeApi.likePost).mockResolvedValue({ liked: true, likeCount: 1 })
      fetchTimeline.mockResolvedValueOnce(page([item(1)], { nextCursor: 'next' }))
      const { wrapper } = await mountScreen('/')
      let resolve!: (value: CursorPage<TimelineItem>) => void
      fetchTimeline.mockReturnValue(new Promise((done) => (resolve = done)))
      wrapper.findComponent(InfiniteScroll).vm.$emit('load') // 続きを読み始める
      await click('[data-test="like"]')

      resolve(page([item(1)])) // 古い値（いいねしていない）が届く
      await flushPromises()

      expect(hearts(wrapper)[0]).toBe('true')
    })

    it('消されていた投稿のハートを押すと、一覧から外れる', async () => {
      vi.mocked(likeApi.likePost).mockRejectedValue(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )
      const { wrapper } = await mountScreen('/')

      await click('[data-test="like"]') // 一番上は投稿2

      expect(contents(wrapper)).toEqual(['投稿1'])
    })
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

      expect(fetchCount).toHaveBeenCalledWith('all', 'head')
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

  describe('「フォロー中」のタブ', () => {
    const following = '#timeline-tab-following'
    const fetchProfile = vi.mocked(usersApi.fetchProfile)
    const NOBODY =
      'まだ誰もフォローしていません。『すべて』や検索から、気になる人を探してみましょう'

    beforeEach(() => {
      fetchTimeline.mockImplementation(async (tab) =>
        tab === 'all' ? page([item(2), item(1)]) : page([item(1, 'フォローした人')]),
      )
      fetchProfile.mockResolvedValue(profile({ isMe: true, followingCount: 1 }))
    })

    it('押すと、その一覧に替わる。次に開いても「フォロー中」', async () => {
      const first = await mountScreen('/')

      await click(following)

      expect(fetchTimeline).toHaveBeenLastCalledWith('following', null)
      expect(contents(first.wrapper)).toEqual(['フォローした人'])
      first.wrapper.unmount()
      const again = await mountScreen('/')
      expect(contents(again.wrapper)).toEqual(['フォローした人'])
    })

    it('覚えたタブは、ほかの利用者には使わない', async () => {
      localStorage.setItem('hontomo:timeline-tab:9', 'following')

      await mountScreen('/')

      expect(fetchTimeline).toHaveBeenCalledWith('all', null)
      expect(fetchTimeline).not.toHaveBeenCalledWith('following', null)
    })

    it('切り替えの途中で届いた、前のタブの返事は出さない', async () => {
      let resolve!: (value: CursorPage<TimelineItem>) => void
      fetchTimeline.mockReturnValueOnce(new Promise((done) => (resolve = done)))
      const { wrapper } = await mountScreen('/')

      await click(following)
      resolve(page([item(9, '遅れた')]))
      await flushPromises()

      expect(contents(wrapper)).toEqual(['フォローした人'])
    })

    it('同じタブを押し直すと、読み直す', async () => {
      await mountScreen('/')

      await click('#timeline-tab-all')

      expect(fetchTimeline).toHaveBeenCalledTimes(2)
      expect(fetchTimeline).toHaveBeenLastCalledWith('all', null)
    })

    it('新しい投稿の数は、今のタブで聞き、切り替えると0に戻す', async () => {
      fetchCount.mockResolvedValue(2)
      const { wrapper } = await mountScreen('/')
      await minute()
      expect(wrapper.find('[data-test="new-posts"]').exists()).toBe(true)

      await click(following)
      expect(wrapper.find('[data-test="new-posts"]').exists()).toBe(false)
      await minute()

      expect(fetchCount).toHaveBeenLastCalledWith('following', 'head')
    })

    it('自分の新しい投稿は、このタブでも一番上に足す', async () => {
      const { wrapper } = await mountScreen('/')
      await click(following)

      emitPostEvent({ type: 'created', post: post({ id: 3, content: '新しい' }) })
      await flushPromises()

      expect(contents(wrapper)).toEqual(['新しい', 'フォローした人'])
    })

    it.each([
      ['0人', () => fetchProfile.mockResolvedValue(profile({ followingCount: 0 })), NOBODY],
      [
        '1人以上',
        () => fetchProfile.mockResolvedValue(profile({ followingCount: 1 })),
        'まだ投稿がありません',
      ],
      ['数が読めない', () => fetchProfile.mockRejectedValue(failure), 'まだ投稿がありません'],
    ])('空のとき、フォローが%s', async (_name, arrange, message) => {
      arrange()
      fetchTimeline.mockResolvedValue(page([], { headCursor: null }))
      localStorage.setItem('hontomo:timeline-tab:1', 'following')

      const { wrapper } = await mountScreen('/')

      expect(fetchProfile).toHaveBeenCalledWith('me')
      expect(wrapper.get('[data-test="empty"]').text()).toBe(message)
      // 「ユーザーを検索」は、誰もフォローしていないときだけ
      expect(wrapper.find('[data-test="find-users"]').exists()).toBe(message === NOBODY)
    })

    it('「ユーザーを検索」で、検索の「ユーザー」タブへ（T-39）', async () => {
      fetchProfile.mockResolvedValue(profile({ followingCount: 0 }))
      fetchTimeline.mockResolvedValue(page([], { headCursor: null }))
      localStorage.setItem('hontomo:timeline-tab:1', 'following')
      const { wrapper } = await mountScreen('/')

      const button = wrapper.get('[data-test="find-users"]')

      expect(button.text()).toBe('ユーザーを検索')
      expect(button.attributes('href')).toBe('/search?tab=users')
    })

    it('数が届くまで、空の文言は出さない', async () => {
      fetchProfile.mockReturnValue(new Promise(() => {}))
      fetchTimeline.mockResolvedValue(page([], { headCursor: null }))
      localStorage.setItem('hontomo:timeline-tab:1', 'following')

      const { wrapper } = await mountScreen('/')

      expect(wrapper.text()).not.toContain('まだ')
    })
  })
})
