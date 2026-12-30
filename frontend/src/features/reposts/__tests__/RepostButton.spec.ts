import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { post } from '@/features/posts/__tests__/fixtures'
import { collectPostEvents, mountPart } from '@/features/posts/__tests__/mountPosts'
import { user } from '@/features/follows/__tests__/fixtures'
import * as followApi from '@/features/follows/followApi'
import { ApiError } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { mdiRepeatVariant } from '@mdi/js'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import * as repostsApi from '../repostsApi'
import RepostButton from '../RepostButton.vue'
import repostButtonSource from '../RepostButton.vue?raw'

vi.mock('../repostsApi')
vi.mock('@/features/follows/followApi')

const repostPost = vi.mocked(repostsApi.repostPost)
const unrepostPost = vi.mocked(repostsApi.unrepostPost)

describe('RepostButton（矢印の行）', () => {
  let style: HTMLStyleElement
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    repostPost.mockResolvedValue({ reposted: true, repostCount: 1 })
    unrepostPost.mockResolvedValue({ reposted: false, repostCount: 0 })
    vi.mocked(repostsApi.fetchPostReposts).mockResolvedValue({ items: [], nextCursor: null })
    // Vitestは通常CSSを省くので、この部品の実際のstyleをDOMへ入れて薄さを確かめる。
    // CSSのクラス名や実装の変数には依存しない。
    style = document.createElement('style')
    style.textContent = Array.from(
      repostButtonSource.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g),
      (match) => match[1] ?? '',
    ).join('\n')
    document.head.append(style)
  })
  afterEach(() => {
    style?.remove()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const heart = () => body().get('[data-test="repost"]')
  const counts = () => body().find('[data-test="repost-count"]')

  it('0 のときは数を出さない。矢印は「リポスト」で、押していない', async () => {
    await mountPart(RepostButton, { post: post() })

    expect(heart().attributes('aria-label')).toBe('リポスト')
    expect(heart().attributes('aria-pressed')).toBe('false')
    expect(counts().exists()).toBe(false)
  })

  it('押すとすぐ緑と 1。もう一度で戻る', async () => {
    await mountPart(RepostButton, { post: post() })

    await click('[data-test="repost"]')

    expect(heart().attributes('aria-pressed')).toBe('true')
    expect(heart().classes()).toContain('text-success')
    expect(heart().attributes('aria-label')).toBe('リポスト') // 名前は変えない
    expect(counts().text()).toBe('1')
    expect(counts().attributes('aria-label')).toBe('1人がリポスト。リポストしたユーザーを見る')

    await click('[data-test="repost"]')

    expect(heart().attributes('aria-pressed')).toBe('false')
    expect(heart().classes()).not.toContain('text-success')
    expect(counts().exists()).toBe(false)
  })

  it('画面を離れても、最後に押した状態まで送る', async () => {
    let resolve!: (value: repostsApi.RepostResult) => void
    repostPost.mockReturnValue(new Promise((done) => (resolve = done)))
    const { wrapper } = await mountPart(RepostButton, { post: post({ id: 7 }) })

    await click('[data-test="repost"]')
    await click('[data-test="repost"]')
    wrapper.unmount()
    resolve({ reposted: true, repostCount: 1 })
    await flushPromises()

    expect(unrepostPost).toHaveBeenCalledWith(7)
  })

  it('数を押すと、一覧を開いて読む', async () => {
    await mountPart(RepostButton, { post: post({ id: 7, repostCount: 5 }) })
    expect(repostsApi.fetchPostReposts).not.toHaveBeenCalled()

    await click('[data-test="repost-count"]')

    expect(repostsApi.fetchPostReposts).toHaveBeenCalledWith(7, null)
    expect(body().text()).toContain('リポストしたユーザー')
    expect(body().text()).toContain('まだリポストはありません')
  })

  it('一覧を閉じたら、数のボタンにフォーカスを戻す', async () => {
    await mountPart(RepostButton, { post: post({ repostCount: 5 }) })
    ;(counts().element as HTMLElement).focus()
    await click('[data-test="repost-count"]')

    await click('[data-test="close-users"]')

    expect(document.activeElement).toBe(counts().element)
  })

  it('閉じたときに数のボタンがなくなっていたら、矢印へ戻す', async () => {
    const { wrapper } = await mountPart(RepostButton, {
      post: post({ repostCount: 1, reposted: true }),
    })
    await click('[data-test="repost-count"]')
    // 開いている間に、数が 0 になった
    await wrapper.setProps({ post: post({ repostCount: 0, reposted: false }) })

    await click('[data-test="close-users"]')

    expect(document.activeElement).toBe(heart().element)
  })

  it('矢印はmdiRepeatVariantで、いいねと同じ小さいボタン', async () => {
    await mountPart(RepostButton, { post: post() })
    expect(heart().find(`path[d="${mdiRepeatVariant}"]`).exists()).toBe(true)
    expect(heart().classes()).toContain('v-btn--size-small')
    expect(heart().classes()).toContain('v-btn--density-comfortable')
  })

  it.each(['クリック', 'Enter', 'Space'] as const)(
    'できない矢印もフォーカスでき、%sで送信せず理由を出す',
    async (method) => {
      const { pinia } = await mountPart(RepostButton, { post: post({ canRepost: false }) })
      expect(heart().attributes('disabled')).toBeUndefined()
      expect(heart().attributes('aria-disabled')).toBe('true')
      expect(heart().attributes('title')).toBe('メンバー限定の投稿はリポストできません')
      expect(getComputedStyle(heart().element).opacity).toBe('0.4')
      ;(heart().element as HTMLElement).focus()
      expect(document.activeElement).toBe(heart().element)
      if (method !== 'クリック') {
        // jsdomはネイティブbuttonのキー操作によるclickを合成しない。
        const key = method === 'Enter' ? 'Enter' : ' '
        await heart().trigger('keydown', { key })
        await heart().trigger('keyup', { key })
      }
      await heart().trigger('click')
      await flushPromises()
      expect(repostPost).not.toHaveBeenCalled()
      expect(unrepostPost).not.toHaveBeenCalled()
      expect(useSnackbarStore(pinia).message).toBe('メンバー限定の投稿はリポストできません')
      await heart().trigger('mousedown', { clientX: 1, clientY: 1 })
      expect(heart().find('.v-ripple__container').exists()).toBe(false)
    },
  )

  it('できない矢印でも数は使え、0になって閉じたら薄い矢印へ戻す', async () => {
    const { wrapper } = await mountPart(RepostButton, {
      post: post({ canRepost: false, repostCount: 1 }),
    })
    await click('[data-test="repost-count"]')
    expect(repostsApi.fetchPostReposts).toHaveBeenCalledExactlyOnceWith(1, null)
    await wrapper.setProps({ post: post({ canRepost: false, repostCount: 0 }) })
    await click('[data-test="close-users"]')
    expect(document.activeElement).toBe(heart().element)
    expect(repostPost).not.toHaveBeenCalled()
  })

  it('一覧を開くたびに読み直す', async () => {
    await mountPart(RepostButton, { post: post({ repostCount: 5 }) })
    await click('[data-test="repost-count"]')
    await click('[data-test="close-users"]')
    vi.mocked(repostsApi.fetchPostReposts).mockResolvedValue({ items: [user()], nextCursor: null })
    await click('[data-test="repost-count"]')
    expect(repostsApi.fetchPostReposts).toHaveBeenCalledTimes(2)
    expect(body().get('[data-test="user"]').text()).toContain('花子')
  })

  it('一覧の最初の404は文を出し、再読込や投稿削除の知らせを出さない', async () => {
    const { events, scope } = collectPostEvents()
    try {
      vi.mocked(repostsApi.fetchPostReposts).mockRejectedValue(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )
      await mountPart(RepostButton, { post: post({ repostCount: 5 }) })
      await click('[data-test="repost-count"]')
      expect(body().get('[role="alert"]').text()).toBe('この投稿は見つかりません')
      expect(body().find('[data-test="reload-users"]').exists()).toBe(false)
      expect(events).toEqual([])
    } finally {
      scope.stop()
    }
  })

  it('一覧のほかの失敗は再読込できる', async () => {
    vi.mocked(repostsApi.fetchPostReposts).mockRejectedValueOnce(new Error('通信失敗'))
    await mountPart(RepostButton, { post: post({ repostCount: 5 }) })
    await click('[data-test="repost-count"]')
    expect(body().get('[role="alert"]').text()).toBe('読み込みに失敗しました')
    await click('[data-test="reload-users"]')
    expect(repostsApi.fetchPostReposts).toHaveBeenCalledTimes(2)
    expect(body().text()).toContain('まだリポストはありません')
  })

  it('20人ずつ続けて読み、続きの失敗でも前の人を残し、再試行できる', async () => {
    const first = Array.from({ length: 20 }, (_, index) =>
      user({ id: index + 2, username: `reader${index}`, displayName: `読者${index}` }),
    )
    vi.mocked(repostsApi.fetchPostReposts).mockResolvedValueOnce({
      items: first,
      nextCursor: 'next',
    })
    const { wrapper } = await mountPart(RepostButton, { post: post({ id: 7, repostCount: 21 }) })
    await click('[data-test="repost-count"]')
    expect(body().findAll('[data-test="user"]')).toHaveLength(20)
    vi.mocked(repostsApi.fetchPostReposts).mockRejectedValueOnce(new Error('続き失敗'))
    wrapper.getComponent(InfiniteScroll).vm.$emit('load')
    await flushPromises()
    expect(repostsApi.fetchPostReposts).toHaveBeenLastCalledWith(7, 'next')
    expect(body().findAll('[data-test="user"]')).toHaveLength(20)
    expect(body().text()).toContain('読み込みに失敗しました')
    vi.mocked(repostsApi.fetchPostReposts).mockResolvedValueOnce({
      items: [user({ id: 50, displayName: '最後の人' })],
      nextCursor: null,
    })
    const retry = body()
      .findAll('button')
      .find((button) => button.text() === 'もう一度読み込む')
    expect(retry).toBeDefined()
    await retry!.trigger('click')
    await flushPromises()
    expect(repostsApi.fetchPostReposts).toHaveBeenLastCalledWith(7, 'next')
    expect(body().findAll('[data-test="user"]')).toHaveLength(21)
    expect(body().text()).toContain('最後の人')
  })

  it.each([375, 1280])('幅%iの一覧はスマホだけ全画面で、フォローもできる', async (width) => {
    vi.stubGlobal('innerWidth', width)
    vi.mocked(repostsApi.fetchPostReposts).mockResolvedValue({ items: [user()], nextCursor: null })
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
    await mountPart(RepostButton, { post: post({ repostCount: 5 }) })
    await click('[data-test="repost-count"]')
    expect(body().get('[role="dialog"]').classes().includes('v-dialog--fullscreen')).toBe(
      width === 375,
    )
    await click('[data-test="follow-label"]')
    expect(followApi.followUser).toHaveBeenCalledExactlyOnceWith('hanako')
    expect(body().get('[data-test="user"]').text()).toContain('フォロー中')
    expect(body().find('[data-test="close-users"]').exists()).toBe(true)
  })

  it('一覧の名前を押すと閉じてプロフィールへ移る', async () => {
    vi.mocked(repostsApi.fetchPostReposts).mockResolvedValue({ items: [user()], nextCursor: null })
    const { router } = await mountPart(RepostButton, { post: post({ repostCount: 5 }) })
    await click('[data-test="repost-count"]')
    await click('[data-test="user"] a.name')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/hanako'))
    expect(body().find('[data-test="close-users"]').exists()).toBe(false)
  })
})
