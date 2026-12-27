import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen, nextMillisecond } from '../../../shared/__tests__/mountScreen'
import * as groupsApi from '../groupsApi'
import { group } from './fixtures'

vi.mock('../groupsApi')

const fetchJoinedGroups = vi.mocked(groupsApi.fetchJoinedGroups)
const exploreGroups = vi.mocked(groupsApi.exploreGroups)

type Page = CursorPage<groupsApi.Group>
const page = (items: groupsApi.Group[], nextCursor: string | null = null): Page => ({
  items,
  nextCursor,
})

const TOO_LONG = '検索する言葉は50文字以内で入力してください'
const FAILED = '読み込みに失敗しました'

const mine = group({ id: 6, name: '海外文学の会', myStatus: 'member' })
const found = group()

const cards = () => body().findAll('[data-test="group-card"]')
const box = () => body().get<HTMLInputElement>('input[name="q"]')
const tab = (name: 'joined' | 'explore') => body().get(`#groups-tab-${name}`)

async function search(words: string) {
  await box().setValue(words)
  await body().get('form[role="search"]').trigger('submit')
  await flushPromises()
}

// 打つのを止めて、0.3秒待つ
async function type(words: string) {
  await box().setValue(words)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
}

// 画面を出した直後に打つと気づかれないことがあるので、1ミリ秒進めてから打つ
function useFakeTimeout() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  nextMillisecond()
}

describe('GroupsPage（S-11 グループの一覧）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchJoinedGroups.mockResolvedValue(page([mine]))
    exploreGroups.mockResolvedValue(page([found]))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('タブと URL', () => {
    it('はじめは「参加中」。「探す」は読まない', async () => {
      await mountScreen('/groups')

      expect(tab('joined').attributes('aria-selected')).toBe('true')
      expect(fetchJoinedGroups).toHaveBeenCalledWith(null)
      expect(exploreGroups).not.toHaveBeenCalled()
      expect(body().text()).toContain('海外文学の会')
      expect(body().find('input[name="q"]').exists()).toBe(false)
    })

    it('「探す」を押すと URL の tab が変わり、全部を読む（履歴は増やさない）', async () => {
      const { router } = await mountScreen('/groups')
      const push = vi.spyOn(router, 'push')
      fetchJoinedGroups.mockClear()

      await click('#groups-tab-explore')

      await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'explore' }))
      await flushPromises()
      expect(exploreGroups).toHaveBeenCalledWith('', null)
      expect(fetchJoinedGroups).not.toHaveBeenCalled()
      expect(push).not.toHaveBeenCalled()
      expect(body().text()).toContain('SF 読書会')
      expect(body().text()).not.toContain('海外文学の会')
    })

    it('?tab=explore で開くと「探す」。「参加中」は読まない', async () => {
      await mountScreen('/groups?tab=explore')

      expect(tab('explore').attributes('aria-selected')).toBe('true')
      expect(exploreGroups).toHaveBeenCalledWith('', null)
      expect(fetchJoinedGroups).not.toHaveBeenCalled()
      expect(body().text()).toContain('グループ名で探す')
    })

    it.each(['/groups?tab=unknown', '/groups?tab=joined'])('%s は「参加中」', async (path) => {
      await mountScreen(path)

      expect(tab('joined').attributes('aria-selected')).toBe('true')
      expect(fetchJoinedGroups).toHaveBeenCalledWith(null)
      expect(exploreGroups).not.toHaveBeenCalled()
    })

    it.each(['/groups?tab=explore', '/groups?tab=explore&q=SF'])(
      '%s から「参加中」へ切り替えた URL は /groups?tab=joined',
      async (path) => {
        const { router } = await mountScreen(path)

        await click('#groups-tab-joined')

        await vi.waitFor(() =>
          expect(router.currentRoute.value.fullPath).toBe('/groups?tab=joined'),
        )
      },
    )

    it('タブと中身が結び付いている（画面読み上げ向け）', async () => {
      await mountScreen('/groups')

      for (const name of ['joined', 'explore'] as const) {
        await click(`#groups-tab-${name}`)
        const panel = body().get('#groups-tabpanel')

        expect(panel.attributes('role')).toBe('tabpanel')
        expect(tab(name).attributes('aria-controls')).toBe('groups-tabpanel')
        expect(panel.attributes('aria-labelledby')).toBe(`groups-tab-${name}`)
      }
    })

    it.each(['/groups', '/groups?tab=explore'])(
      '%s に「グループを作る」があり、押すとモーダルが開く',
      async (path) => {
        await mountScreen(path)
        expect(body().get('[data-test="create-group"]').text()).toBe('グループを作る')
        expect(body().find('input[name="name"]').exists()).toBe(false)

        await click('[data-test="create-group"]')

        expect(body().find('input[name="name"]').exists()).toBe(true)
      },
    )
  })

  describe('1件に出すもの', () => {
    it('名前のリンク（カードの中のリンクはこれ1つ）・説明・参加方法・メンバー数', async () => {
      await mountScreen('/groups?tab=explore')

      const card = cards()[0]!
      const link = card.get('[data-test="group-link"]')
      expect(link.text()).toContain('SF 読書会')
      expect(link.attributes('href')).toBe('/groups/5')
      expect(card.findAll('a')).toHaveLength(1)
      expect(card.get('[data-test="group-description"]').text()).toBe('SF 好きの集まり')
      expect(card.get('[data-test="group-policy"]').text()).toBe('誰でも入れる')
      expect(card.get('[data-test="group-count"]').text()).toBe('メンバー 24人')
      expect(card.find('[data-test="group-status"]').exists()).toBe(false)
    })

    it('承認制は「承認制」。説明がなければ、説明の欄を出さない', async () => {
      exploreGroups.mockResolvedValue(page([group({ joinPolicy: 'approval', description: null })]))

      await mountScreen('/groups?tab=explore')

      expect(cards()[0]!.get('[data-test="group-policy"]').text()).toBe('承認制')
      expect(cards()[0]!.find('[data-test="group-description"]').exists()).toBe(false)
    })

    it.each([
      ['owner', '管理者'],
      ['member', 'メンバー'],
      ['pending', '承認待ち'],
    ] as const)('自分の立場 %s は「%s」', async (myStatus, label) => {
      fetchJoinedGroups.mockResolvedValue(page([group({ myStatus })]))

      await mountScreen('/groups')

      expect(cards()[0]!.get('[data-test="group-status"]').text()).toBe(label)
    })

    it('名前を押すとグループのページへ', async () => {
      vi.mocked(groupsApi.fetchGroup).mockResolvedValue(group())
      vi.mocked(groupsApi.fetchGroupMembers).mockResolvedValue({ items: [], nextCursor: null })
      const { router } = await mountScreen('/groups?tab=explore')

      await click('[data-test="group-link"]')

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/groups/5'))
    })
  })

  describe('打つたびに探す', () => {
    it('打つのが止まって0.3秒で探し、URL に入れる（履歴は増やさない）', async () => {
      const { router } = await mountScreen('/groups?tab=explore')
      const push = vi.spyOn(router, 'push')
      exploreGroups.mockClear()
      useFakeTimeout()

      await box().setValue('SF')
      await vi.advanceTimersByTimeAsync(299)
      expect(exploreGroups).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await flushPromises()

      expect(router.currentRoute.value.query).toEqual({ tab: 'explore', q: 'SF' })
      expect(exploreGroups).toHaveBeenCalledTimes(1)
      expect(exploreGroups).toHaveBeenCalledWith('SF', null)
      expect(push).not.toHaveBeenCalled()
    })

    it('続けて打つと、探すのは1回だけ', async () => {
      await mountScreen('/groups?tab=explore')
      exploreGroups.mockClear()
      useFakeTimeout()

      await box().setValue('読')
      await vi.advanceTimersByTimeAsync(200)
      await box().setValue('読書')
      await vi.advanceTimersByTimeAsync(200)
      await box().setValue('読書会')
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()

      expect(exploreGroups).toHaveBeenCalledTimes(1)
      expect(exploreGroups).toHaveBeenCalledWith('読書会', null)
    })

    it('日本語の変換中は探さず、決めると探す', async () => {
      await mountScreen('/groups?tab=explore')
      exploreGroups.mockClear()
      useFakeTimeout()

      box().element.value = 'どくしょ'
      box().element.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
      await vi.advanceTimersByTimeAsync(1000)
      await flushPromises()
      expect(exploreGroups).not.toHaveBeenCalled()

      box().element.value = '読書'
      box().element.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
      await box().trigger('compositionend')
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()

      expect(exploreGroups).toHaveBeenCalledTimes(1)
      expect(exploreGroups).toHaveBeenCalledWith('読書', null)
    })

    it('Enter ですぐ探し、あとから同じ言葉でもう一度は探さない', async () => {
      const { router } = await mountScreen('/groups?tab=explore')
      exploreGroups.mockClear()
      useFakeTimeout()

      await search('SF')

      expect(router.currentRoute.value.query).toEqual({ tab: 'explore', q: 'SF' })
      expect(exploreGroups).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1000)
      await flushPromises()
      expect(exploreGroups).toHaveBeenCalledTimes(1)
    })

    it('変換中の Enter では送らない', async () => {
      await mountScreen('/groups?tab=explore')
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })

      box().element.dispatchEvent(event)

      expect(event.defaultPrevented).toBe(true)
    })

    it('前後の空白は取って探し、欄は打ったまま', async () => {
      const { router } = await mountScreen('/groups?tab=explore')

      await search('　SF ')

      expect(router.currentRoute.value.query).toEqual({ tab: 'explore', q: 'SF' })
      expect(exploreGroups).toHaveBeenLastCalledWith('SF', null)
      expect(box().element.value).toBe('　SF ')
    })

    it('?q= で開くと、欄に入れて探す', async () => {
      await mountScreen('/groups?tab=explore&q=SF')

      expect(box().element.value).toBe('SF')
      expect(exploreGroups).toHaveBeenCalledTimes(1)
      expect(exploreGroups).toHaveBeenCalledWith('SF', null)
    })

    it('q が2つある URL は、言葉が空とみなす', async () => {
      await mountScreen('/groups?tab=explore&q=a&q=b')

      expect(box().element.value).toBe('')
      expect(exploreGroups).toHaveBeenCalledTimes(1)
      expect(exploreGroups).toHaveBeenCalledWith('', null)
    })

    it('欄を空にすると、もう一度全部を読む', async () => {
      const { router } = await mountScreen('/groups?tab=explore&q=SF')
      exploreGroups.mockClear()
      useFakeTimeout()

      await type('')

      expect(router.currentRoute.value.query).toEqual({ tab: 'explore' })
      expect(exploreGroups).toHaveBeenCalledTimes(1)
      expect(exploreGroups).toHaveBeenCalledWith('', null)
      expect(body().text()).toContain('SF 読書会')
    })

    it('50文字は探す', async () => {
      await mountScreen('/groups?tab=explore')

      await search('あ'.repeat(50))

      expect(exploreGroups).toHaveBeenLastCalledWith('あ'.repeat(50), null)
      expect(body().text()).not.toContain(TOO_LONG)
    })

    it('51文字を打ったら、欄の下に文言を出して探さず、前の結果も出さない', async () => {
      await mountScreen('/groups?tab=explore&q=SF')
      exploreGroups.mockClear()
      useFakeTimeout()

      await type('あ'.repeat(51))

      expect(box().element.closest('.v-input')!.textContent).toContain(TOO_LONG)
      expect(cards()).toHaveLength(0)
      expect(exploreGroups).not.toHaveBeenCalled()
    })

    it('51文字の URL で開いても、探さない', async () => {
      await mountScreen(`/groups?tab=explore&q=${encodeURIComponent('あ'.repeat(51))}`)

      expect(box().element.closest('.v-input')!.textContent).toContain(TOO_LONG)
      expect(cards()).toHaveLength(0)
      expect(exploreGroups).not.toHaveBeenCalled()
    })

    it('打った直後にほかの画面へ移っても、一覧に引き戻さない', async () => {
      const { router } = await mountScreen('/groups?tab=explore')
      useFakeTimeout()

      await box().setValue('SF')
      await router.push('/no-such-page')
      await vi.advanceTimersByTimeAsync(1000)
      await flushPromises()

      expect(router.currentRoute.value.path).toBe('/no-such-page')
    })
  })

  describe('言葉を覚える', () => {
    it('「参加中」へ行って戻ると、言葉が戻る。「参加中」の URL に q は付けない', async () => {
      const { router } = await mountScreen('/groups?tab=explore')
      await search('SF')

      await click('#groups-tab-joined')
      await vi.waitFor(() => expect(tab('joined').attributes('aria-selected')).toBe('true'))
      expect(router.currentRoute.value.query.q).toBeUndefined()
      exploreGroups.mockClear()

      await click('#groups-tab-explore')
      await vi.waitFor(() =>
        expect(router.currentRoute.value.query).toEqual({ tab: 'explore', q: 'SF' }),
      )
      await flushPromises()

      expect(box().element.value).toBe('SF')
      expect(exploreGroups).toHaveBeenCalledWith('SF', null)
      expect(exploreGroups).not.toHaveBeenCalledWith('', null)
    })

    it('ほかの画面へ移ると、言葉は消える', async () => {
      const { router } = await mountScreen('/groups?tab=explore')
      await search('SF')

      await router.push('/no-such-page')
      await flushPromises()
      await router.push('/groups?tab=explore')
      await flushPromises()

      expect(box().element.value).toBe('')
    })
  })

  describe('古い返事を使わない', () => {
    it('前の言葉の返事があとから届いても、使わない', async () => {
      let finish: (value: Page) => void = () => {}
      exploreGroups.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      await mountScreen('/groups?tab=explore&q=a')
      exploreGroups.mockResolvedValue(page([group({ id: 7, name: '新しい結果' })]))

      await search('b')
      finish(page([group({ id: 8, name: '古い結果' })]))
      await flushPromises()

      expect(body().text()).toContain('新しい結果')
      expect(body().text()).not.toContain('古い結果')
    })

    it.each([
      ['joined', 'explore'],
      ['explore', 'joined'],
    ] as const)('前のタブ（%s）の返事があとから届いても、使わない', async (first, next) => {
      let finish: (value: Page) => void = () => {}
      const late = new Promise<Page>((resolve) => (finish = resolve))
      if (first === 'joined') fetchJoinedGroups.mockReturnValueOnce(late)
      else exploreGroups.mockReturnValueOnce(late)
      await mountScreen(`/groups?tab=${first}`)

      await click(`#groups-tab-${next}`)
      await vi.waitFor(() => expect(cards()).toHaveLength(1))
      finish(page([group({ id: 8, name: '古い結果' })]))
      await flushPromises()

      expect(body().text()).not.toContain('古い結果')
      expect(cards()).toHaveLength(1)
    })
  })

  describe('空・読み込み中・失敗・続き', () => {
    it('「参加中」が空なら文言と「グループを探す」。押すと「探す」へ', async () => {
      fetchJoinedGroups.mockResolvedValue(page([]))
      const { router } = await mountScreen('/groups')
      expect(body().text()).toContain('まだ参加しているグループはありません')
      expect(body().get('[data-test="go-explore"]').text()).toBe('グループを探す')

      await click('[data-test="go-explore"]')

      await vi.waitFor(() => expect(router.currentRoute.value.query).toEqual({ tab: 'explore' }))
      await flushPromises()
      expect(exploreGroups).toHaveBeenCalledWith('', null)
    })

    it('「探す」で言葉がなく0件なら「まだグループはありません」', async () => {
      exploreGroups.mockResolvedValue(page([]))

      await mountScreen('/groups?tab=explore')

      expect(body().text()).toContain('まだグループはありません')
      expect(body().text()).not.toContain('一致する')
      expect(body().find('[data-test="go-explore"]').exists()).toBe(false)
    })

    it('言葉で探して0件なら、その言葉を入れた文言', async () => {
      exploreGroups.mockResolvedValue(page([]))

      await mountScreen('/groups?tab=explore&q=SF')

      expect(body().text()).toContain('「SF」に一致するグループは見つかりませんでした')
      expect(body().text()).not.toContain('まだグループはありません')
    })

    it.each(['joined', 'explore'])('%s の読み込み中はスケルトン', async (name) => {
      fetchJoinedGroups.mockReturnValue(new Promise(() => {}))
      exploreGroups.mockReturnValue(new Promise(() => {}))

      const { wrapper } = await mountScreen(`/groups?tab=${name}`)

      expect(wrapper.find('.v-skeleton-loader').exists()).toBe(true)
      expect(body().text()).not.toContain('まだ')
    })

    it.each(['joined', 'explore'] as const)(
      '%s の失敗は「読み込みに失敗しました」で、もう一度読み込める',
      async (name) => {
        const fetch = name === 'joined' ? fetchJoinedGroups : exploreGroups
        fetch.mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
        await mountScreen(`/groups?tab=${name}`)
        expect(body().text()).toContain(FAILED)
        expect(body().get('[data-test="reload-groups"]').text()).toBe('もう一度読み込む')

        await click('[data-test="reload-groups"]')

        expect(fetch).toHaveBeenCalledTimes(2)
        expect(cards()).toHaveLength(1)
        expect(body().text()).not.toContain(FAILED)
      },
    )

    it('サーバーが言葉の項目の文言を返したら、それを出す', async () => {
      exploreGroups.mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '確認してください', { q: TOO_LONG }),
      )

      await mountScreen('/groups?tab=explore&q=SF')

      expect(body().text()).toContain(TOO_LONG)
      expect(body().text()).not.toContain(FAILED)
      expect(body().find('[data-test="reload-groups"]').exists()).toBe(true)
    })

    it.each([
      ['joined', '', [null]],
      ['explore', '&q=SF', ['SF', null]],
    ] as const)('%s は、下まで来たら続きを読んで足す', async (name, query, first) => {
      const fetch = name === 'joined' ? fetchJoinedGroups : exploreGroups
      fetch
        .mockResolvedValueOnce(page([group()], 'next'))
        .mockResolvedValueOnce(page([group({ id: 7, name: '続きのグループ' })]))
      const { wrapper } = await mountScreen(`/groups?tab=${name}${query}`)
      expect(fetch).toHaveBeenLastCalledWith(...first)

      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()

      expect(fetch).toHaveBeenLastCalledWith(...first.slice(0, -1), 'next')
      expect(cards()).toHaveLength(2)
      expect(body().text()).toContain('続きのグループ')
    })
  })
})
