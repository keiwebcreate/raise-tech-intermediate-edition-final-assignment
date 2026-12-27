import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountPart } from '@/features/posts/__tests__/mountPosts'
import type { UserListItem } from '@/features/users/usersApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import * as followApi from '../followApi'
import { useFollowStore } from '../followStore'
import UserListDialog from '../UserListDialog.vue'
import { user } from './fixtures'

vi.mock('../followApi')

const fetchPage = vi.fn<(cursor: string | null) => Promise<CursorPage<UserListItem>>>()
const page = (
  items: UserListItem[],
  nextCursor: string | null = null,
): CursorPage<UserListItem> => ({ items, nextCursor })

describe('UserListDialog（M-02 ユーザーの一覧）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchPage.mockResolvedValue(page([user({ bio: '本が好き' })]))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function mountDialog() {
    const mounted = await mountPart(UserListDialog, {
      modelValue: false,
      title: 'いいねしたユーザー',
      empty: 'まだいいねはありません',
      fetchPage,
      'onUpdate:modelValue': (value: boolean) =>
        void mounted.wrapper.setProps({ modelValue: value }),
    })
    const open = async () => {
      await mounted.wrapper.setProps({ modelValue: true })
      await flushPromises()
    }
    return { ...mounted, open }
  }

  it('開くまで読まず、開くと1件目から出す', async () => {
    const { open } = await mountDialog()
    expect(fetchPage).not.toHaveBeenCalled()

    await open()

    expect(fetchPage).toHaveBeenCalledWith(null)
    for (const part of ['いいねしたユーザー', '花子', '@hanako', '本が好き', 'フォローする']) {
      expect(body().text()).toContain(part)
    }
  })

  it('開くたびに読み直す', async () => {
    const { open } = await mountDialog()
    await open()
    await click('[data-test="close-users"]')
    fetchPage.mockResolvedValue(page([user({ id: 3, username: 'jiro', displayName: '次郎' })]))

    await open()

    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(body().text()).toContain('次郎')
    expect(body().text()).not.toContain('花子')
  })

  it('下の端で、続きを読んで足す', async () => {
    fetchPage.mockResolvedValueOnce(page([user()], 'next'))
    const { open, wrapper } = await mountDialog()
    await open()
    fetchPage.mockResolvedValue(page([user({ id: 3, username: 'jiro', displayName: '次郎' })]))

    wrapper.findComponent(InfiniteScroll).vm.$emit('load')
    await flushPromises()

    expect(fetchPage).toHaveBeenLastCalledWith('next')
    expect(body().text()).toContain('花子')
    expect(body().text()).toContain('次郎')
  })

  it('0人は、渡された文言', async () => {
    fetchPage.mockResolvedValue(page([]))
    const { open } = await mountDialog()

    await open()

    expect(body().text()).toContain('まだいいねはありません')
  })

  it('見つからない（404）は、サーバーの文言', async () => {
    fetchPage.mockRejectedValue(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
    const { open } = await mountDialog()

    await open()

    expect(body().text()).toContain('この投稿は見つかりません')
    expect(body().find('[data-test="reload-users"]').exists()).toBe(false)
  })

  it('ほかの失敗は「読み込みに失敗しました」で、もう一度読める', async () => {
    fetchPage.mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
    const { open } = await mountDialog()
    await open()
    expect(body().text()).toContain('読み込みに失敗しました')

    await click('[data-test="reload-users"]')

    expect(body().text()).toContain('花子')
  })

  it('名前を押すと、閉じてからプロフィールへ', async () => {
    const { open, router, wrapper } = await mountDialog()
    await open()

    await click('[data-test="user"] a.name')

    expect(wrapper.props('modelValue')).toBe(false)
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/hanako'))
  })

  // 今見ているプロフィールと同じ人だと、URL が変わらない
  it('今いる画面と同じ行き先でも閉じる', async () => {
    const { open, router, wrapper } = await mountDialog()
    await router.push('/users/hanako')
    await open()

    await click('[data-test="user"] a.name')

    expect(wrapper.props('modelValue')).toBe(false)
  })

  it('フォローのボタンを押しても閉じない', async () => {
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
    const { open, wrapper } = await mountDialog()
    await open()

    await click('[data-test="follow-label"]')

    expect(wrapper.props('modelValue')).toBe(true)
    expect(body().text()).toContain('フォロー中')
  })

  it('閉じたあとに届いた返事は、次に開いたときに使わない', async () => {
    let resolve!: (value: CursorPage<UserListItem>) => void
    fetchPage.mockReturnValueOnce(new Promise((done) => (resolve = done)))
    const { open } = await mountDialog()
    await open()
    await click('[data-test="close-users"]')
    resolve(page([user({ displayName: '遅れた' })]))
    fetchPage.mockReturnValue(new Promise(() => {}))

    await open()

    expect(body().text()).not.toContain('遅れた')
  })

  it('読んだ人の状態を、フォローのストアに教える', async () => {
    fetchPage.mockResolvedValue(page([user({ following: true })]))
    const { open, pinia } = await mountDialog()

    await open()

    expect(useFollowStore(pinia).isFollowing(user({ following: false }))).toBe(true)
  })
})
