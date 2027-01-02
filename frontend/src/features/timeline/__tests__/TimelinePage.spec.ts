import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

vi.mock('@/features/groups/groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/groups/groupsApi')>()),
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))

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
import { deferred, openGroup } from '../../posts/__tests__/postPlaceHelpers'
import { expectReposts, mockRepostRequests } from '../../posts/__tests__/repostHelpers'
import { repostRowCases } from '../../posts/__tests__/repostRowCases'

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
    vi.mocked(fetchPostableGroups).mockResolvedValue([])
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

  describe('リポストのボタン', () => {
    beforeEach(() => mockRepostRequests())
    afterEach(() => vi.restoreAllMocks())
    it('読み直した値で、覚えていた色と数を上書きする', async () => {
      fetchTimeline.mockResolvedValue(page([{ kind: 'post', post: post({ repostCount: 2 }) }]))
      const { wrapper } = await mountScreen('/')
      await click('[data-test="repost"]')
      expectReposts(wrapper, 3, true)
      fetchTimeline.mockResolvedValue(page([{ kind: 'post', post: post({ repostCount: 8 }) }]))
      await click('#timeline-tab-all')
      expect(fetchTimeline).toHaveBeenCalledTimes(2)
      expectReposts(wrapper, 8, false)
    })
  })

  describe('リポストの行', () => {
    const row = (target: ReturnType<typeof post>, id: number): TimelineItem => ({
      kind: 'repost',
      post: target,
      repostedBy: { id, username: `reader${id}`, displayName: `読者${id}`, iconUrl: null },
      repostedAt: '2026-12-30T20:00:00Z',
    })
    repostRowCases({
      mount: () => mountScreen('/'),
      setPage: (value) => fetchTimeline.mockResolvedValue(value),
      readCount: () => fetchTimeline.mock.calls.length,
      row,
    })
    it.each(['all', 'following'] as const)('%sでもリポストした人をカードへ渡す', async (tab) => {
      localStorage.setItem('hontomo:timeline-tab:1', tab)
      fetchTimeline.mockResolvedValue(page([row(post(), 2)]))
      const { wrapper } = await mountScreen('/')
      expect(fetchTimeline).toHaveBeenCalledWith(tab, null)
      expect(wrapper.get('[data-test="reposted-by"]').text()).toBe('読者2さんがリポスト')
    })
  })

  const contents = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
    wrapper.findAll('[data-test="content"]').map((found) => found.text())
  const minute = async () => {
    await vi.advanceTimersByTimeAsync(60_000)
    await flushPromises()
  }

  describe('「グループ」タブ（#103）', () => {
    beforeEach(() => {
      // 候補の読み込みは、ホーム上の投稿欄と混ぜずに見る。
      vi.stubGlobal('innerWidth', 375)
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup])
    })

    it('3つのタブを出し、グループを押すと一覧が変わり、開き直してもグループ', async () => {
      fetchTimeline.mockImplementation(async (tab) => page([item(tab === 'groups' ? 8 : 1)]))
      const first = await mountScreen('/')
      expect(first.wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual([
        'すべて',
        'フォロー中',
        'グループ',
      ])
      await click('#timeline-tab-groups')
      expect(fetchTimeline).toHaveBeenLastCalledWith('groups', null)
      expect(contents(first.wrapper)).toEqual(['投稿8'])
      expect(first.wrapper.get('#timeline-tabpanel').attributes('aria-labelledby')).toBe(
        'timeline-tab-groups',
      )
      first.wrapper.unmount()
      const again = await mountScreen('/')
      expect(again.wrapper.get('#timeline-tab-groups').attributes('aria-selected')).toBe('true')
      expect(fetchTimeline).toHaveBeenLastCalledWith('groups', null)
      expect(contents(again.wrapper)).toEqual(['投稿8'])
    })

    it.each([
      { label: '参加なし', groups: [], failed: false, message: 'まだグループに参加していません' },
      {
        label: '参加あり',
        groups: [openGroup],
        failed: false,
        message: 'まだグループの投稿がありません',
      },
      {
        label: '候補が読めない',
        groups: [],
        failed: true,
        message: 'まだグループの投稿がありません',
      },
    ])('空のとき：$label', async ({ groups, failed, message }) => {
      if (failed) vi.mocked(fetchPostableGroups).mockRejectedValueOnce(failure)
      else vi.mocked(fetchPostableGroups).mockResolvedValueOnce(groups)
      fetchTimeline.mockResolvedValue(page([], { headCursor: null }))
      const { wrapper } = await mountScreen('/')
      await click('#timeline-tab-groups')
      expect(fetchPostableGroups).toHaveBeenCalledExactlyOnceWith()
      expect(wrapper.get('[data-test="empty"]').text()).toBe(message)
      const link = wrapper.find('[data-test="find-groups"]')
      expect(link.exists()).toBe(!failed && groups.length === 0)
      expect(
        wrapper.findAll('[data-test="find-groups"]').map((item) => ({
          text: item.text(),
          href: item.attributes('href'),
        })),
      ).toEqual(
        !failed && groups.length === 0
          ? [{ text: 'グループを探す', href: '/groups?tab=explore' }]
          : [],
      )
    })

    it('候補の返事まで空の文を出さない', async () => {
      const pending = deferred<GroupOption[]>()
      vi.mocked(fetchPostableGroups).mockReturnValueOnce(pending.promise)
      fetchTimeline.mockResolvedValue(page([], { headCursor: null }))
      const { wrapper } = await mountScreen('/')
      await click('#timeline-tab-groups')
      expect(wrapper.find('[data-test="empty"]').exists()).toBe(false)
      expect(wrapper.find('[data-test="find-groups"]').exists()).toBe(false)
      pending.resolve([])
      await flushPromises()
      expect(wrapper.get('[data-test="empty"]').text()).toBe('まだグループに参加していません')
    })

    it.each(['following-first', 'groups-first'] as const)(
      '速い往復で前の空の判定を使わない：%s',
      async (order) => {
        const oldProfile = deferred<ReturnType<typeof profile>>()
        const oldGroups = deferred<GroupOption[]>()
        const newProfile = deferred<ReturnType<typeof profile>>()
        const newGroups = deferred<GroupOption[]>()
        vi.mocked(usersApi.fetchProfile)
          .mockReturnValueOnce(oldProfile.promise)
          .mockReturnValueOnce(newProfile.promise)
        vi.mocked(fetchPostableGroups)
          .mockReturnValueOnce(oldGroups.promise)
          .mockReturnValueOnce(newGroups.promise)
        fetchTimeline.mockResolvedValue(page([], { headCursor: null }))
        const { wrapper } = await mountScreen('/')
        const first = order === 'following-first' ? 'following' : 'groups'
        const second = first === 'following' ? 'groups' : 'following'
        await click(`#timeline-tab-${first}`)
        await click(`#timeline-tab-${second}`)
        await click(`#timeline-tab-${first}`)
        expect(wrapper.find('[data-test="empty"]').exists()).toBe(false)
        oldProfile.resolve(profile({ followingCount: 0 }))
        oldGroups.resolve([])
        await flushPromises()
        expect(wrapper.find('[data-test="empty"]').exists()).toBe(false)
        newProfile.resolve(profile({ followingCount: 1 }))
        newGroups.resolve([openGroup])
        await flushPromises()
        expect(wrapper.get('[data-test="empty"]').text()).toBe(
          first === 'groups' ? 'まだグループの投稿がありません' : 'まだ投稿がありません',
        )
        expect(wrapper.find('[data-test="find-groups"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="find-users"]').exists()).toBe(false)
      },
    )

    it('タブを替えたあとに届いた古い一覧は使わない', async () => {
      const old = deferred<CursorPage<TimelineItem>>()
      fetchTimeline.mockReturnValueOnce(old.promise).mockResolvedValue(page([item(8)]))
      const { wrapper } = await mountScreen('/')
      await click('#timeline-tab-groups')
      old.resolve(page([item(99, '遅れた外の投稿')]))
      await flushPromises()
      expect(contents(wrapper)).toEqual(['投稿8'])
      expect(fetchTimeline).toHaveBeenLastCalledWith('groups', null)
    })

    const createdCases = (['all', 'following', 'groups'] as const).flatMap((tab) =>
      [false, true].flatMap((inGroup) =>
        (['ready', 'loading', 'failed'] as const).map((status) => ({ tab, inGroup, status })),
      ),
    )
    it.each(createdCases)(
      'created：$tab、グループ=$inGroup、一覧=$status',
      async ({ tab, inGroup, status }) => {
        localStorage.setItem('hontomo:timeline-tab:1', tab)
        const old = deferred<CursorPage<TimelineItem>>()
        if (status === 'loading') fetchTimeline.mockReturnValueOnce(old.promise)
        if (status === 'failed') fetchTimeline.mockRejectedValueOnce(failure)
        const { wrapper } = await mountScreen('/')
        expect(wrapper.get(`#timeline-tab-${tab}`).attributes('aria-selected')).toBe('true')
        const allowed = (tab === 'groups') === inGroup
        const fresh = post({ id: 9, content: '新しい投稿', group: inGroup ? openGroup : null })
        emitPostEvent({ type: 'created', post: fresh })
        if (status === 'ready') emitPostEvent({ type: 'created', post: fresh })
        await flushPromises()
        if (status === 'loading') {
          old.resolve(page([item(1, '古い一覧')]))
          await flushPromises()
        }
        // 読み込み・失敗のときも、今のタブに出ない投稿なら読み直しさえしない。
        expect(fetchTimeline).toHaveBeenCalledTimes(status === 'ready' || !allowed ? 1 : 2)
        const expected =
          status === 'ready'
            ? allowed
              ? ['新しい投稿', '投稿2', '投稿1']
              : ['投稿2', '投稿1']
            : allowed
              ? ['投稿2', '投稿1']
              : status === 'loading'
                ? ['古い一覧']
                : []
        expect(contents(wrapper)).toEqual(expected)
        expect(wrapper.text().includes('読み込みに失敗しました')).toBe(
          status === 'failed' && !allowed,
        )
      },
    )

    it('グループでも updated は差し替え、deleted は外す', async () => {
      const { wrapper } = await mountScreen('/')
      await click('#timeline-tab-groups')
      emitPostEvent({ type: 'updated', post: post({ id: 1, content: '直した', group: openGroup }) })
      emitPostEvent({ type: 'deleted', id: 2 })
      await flushPromises()
      expect(contents(wrapper)).toEqual(['直した'])
    })

    it('グループの新着数を聞き、押すと一覧を読み直す', async () => {
      const scroll = vi.fn<(options: ScrollToOptions) => void>()
      vi.stubGlobal('scrollTo', scroll)
      const { wrapper } = await mountScreen('/')
      await click('#timeline-tab-groups')
      fetchCount.mockResolvedValue(3)
      await minute()
      expect(fetchCount).toHaveBeenLastCalledWith('groups', 'head')
      expect(wrapper.get('[data-test="new-posts"]').text()).toContain('新しい投稿 3件')
      await click('[data-test="new-posts"]')
      expect(fetchTimeline).toHaveBeenLastCalledWith('groups', null)
      expect(wrapper.find('[data-test="new-posts"]').exists()).toBe(false)
      expect(scroll).toHaveBeenCalledWith({ top: 0 })
    })
  })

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

  describe('B-05：新しい投稿の件数ボタン', () => {
    beforeEach(() => {
      fetchCount.mockResolvedValue(3)
    })

    it.each([
      [1280, Node.DOCUMENT_POSITION_FOLLOWING],
      [375, null],
    ])(
      '幅%i：選択タブの直後のパネル先頭に件数ボタンを1つだけ出す',
      async (width, expectedComposerPosition) => {
        vi.stubGlobal('innerWidth', width)
        const { wrapper } = await mountScreen('/')
        await minute()

        const panel = wrapper.get('#timeline-tabpanel')
        const selectedTab = wrapper.get('[role="tab"][aria-selected="true"]')
        expect(panel.attributes('aria-labelledby')).toBe(selectedTab.attributes('id'))
        const buttons = wrapper.findAll('[data-test="new-posts"]')
        expect(buttons).toHaveLength(1)
        const button = panel.get('[data-test="new-posts"]')
        expect(button.text()).toBe('新しい投稿 3件')

        const composer = wrapper.element.querySelector('.composer')
        expect(composer && button.element.compareDocumentPosition(composer)).toBe(
          expectedComposerPosition,
        )
        expect(panel.element.querySelector('.composer')).toBe(composer)
        expect(panel.element.previousElementSibling).toBe(wrapper.get('.v-tabs').element)
        expect(panel.element.firstElementChild?.contains(button.element)).toBe(true)
      },
    )

    it('幅1280：タブを替えると前の件数は消え、入力中の本文は残る', async () => {
      vi.stubGlobal('innerWidth', 1280)
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ isMe: true, followingCount: 1 }))
      const { wrapper } = await mountScreen('/')
      await minute()
      expect(wrapper.get('[data-test="new-posts"]').text()).toBe('新しい投稿 3件')
      await wrapper.get<HTMLTextAreaElement>('textarea[name="content"]').setValue('書きかけの本文')

      await click('#timeline-tab-following')

      expect(wrapper.get('#timeline-tab-following').attributes('aria-selected')).toBe('true')
      expect(wrapper.get('#timeline-tabpanel').attributes('aria-labelledby')).toBe(
        'timeline-tab-following',
      )
      expect(wrapper.find('[data-test="new-posts"]').exists()).toBe(false)
      expect(wrapper.get<HTMLTextAreaElement>('textarea[name="content"]').element.value).toBe(
        '書きかけの本文',
      )
    })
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
