import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { UserListItem } from '@/features/users/usersApi'
import { fetchProfile } from '@/features/users/usersApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import type { CursorPage } from '@/shared/useCursorList'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { click, mountScreen } from '../../../shared/__tests__/mountScreen'
import * as followApi from '../followApi'
import { user } from './fixtures'

vi.mock('../followApi')
vi.mock('@/features/users/usersApi')

const fetchList = vi.mocked(followApi.fetchFollowList)

const page = (
  items: UserListItem[],
  nextCursor: string | null = null,
): CursorPage<UserListItem> => ({ items, nextCursor })

describe('FollowListPage（S-07）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchList.mockResolvedValue(page([user({ followedBy: true, bio: '本が好き' })]))
    vi.mocked(followApi.unfollowUser).mockResolvedValue({ following: false, followerCount: 0 })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('1件に、名前・@ユーザー名・「フォローされています」・自己紹介・ボタンを出す', async () => {
    const { wrapper, pinia } = await mountScreen('/users/Taro/following')

    expect(fetchList).toHaveBeenCalledWith('Taro', 'following', null)
    const row = wrapper.get('[data-test="user"]')
    for (const part of ['花子', '@hanako', 'フォローされています', '本が好き', 'フォローバック']) {
      expect(row.text()).toContain(part)
    }
    expect(row.find('a[href="/users/hanako"]').exists()).toBe(true)
    expect(usePageTitleStore(pinia).current).toEqual({
      path: '/users/Taro/following',
      title: '@taro',
    })
  })

  it('C-14：@hanako を押すとプロフィールへ移り、フォローされていますはリンクの外', async () => {
    vi.mocked(fetchProfile).mockRejectedValue(new ApiError(404, 'USER_NOT_FOUND', ''))
    const { wrapper, router } = await mountScreen('/users/taro/following')
    const row = wrapper.get('[data-test="user"]')

    const username = row
      .findAll('a[href="/users/hanako"]')
      .find((link) => link.text() === '@hanako')
    expect(username?.text()).toBe('@hanako')
    const badge = row.get('small.followed')
    expect(badge.text()).toBe('フォローされています')
    expect(badge.element.closest('a')).toBeNull()
    await username!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/hanako'))
  })

  it('タブを替えると URL が変わり、そのタブの一覧を読む（履歴は増やさない）', async () => {
    const { wrapper, router } = await mountScreen('/users/taro/following')
    fetchList.mockResolvedValue(page([user({ id: 3, username: 'jiro', displayName: '次郎' })]))

    await click('#follow-tab-followers')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/taro/followers'))
    await flushPromises()
    expect(fetchList).toHaveBeenLastCalledWith('taro', 'followers', null)
    expect(wrapper.text()).toContain('次郎')
    expect(wrapper.text()).not.toContain('花子')
  })

  it('前のタブの返事があとから届いても、出さない', async () => {
    let resolve!: (value: CursorPage<UserListItem>) => void
    fetchList.mockReturnValueOnce(new Promise((done) => (resolve = done)))
    const { wrapper, router } = await mountScreen('/users/taro/following')
    fetchList.mockResolvedValue(page([user({ id: 3, username: 'jiro', displayName: '次郎' })]))

    await router.replace('/users/taro/followers')
    await flushPromises()
    resolve(page([user()]))
    await flushPromises()

    expect(wrapper.text()).toContain('次郎')
    expect(wrapper.text()).not.toContain('花子')
  })

  it('解除しても、行は残る', async () => {
    fetchList.mockResolvedValue(page([user({ following: true })]))
    const { wrapper } = await mountScreen('/users/taro/following')

    await click('[data-test="user"] button')
    await click('[data-test="confirm"]')

    expect(wrapper.findAll('[data-test="user"]')).toHaveLength(1)
    expect(wrapper.get('[data-test="follow-label"]').text()).toBe('フォローする')
  })

  it.each([
    ['following', 'まだ誰もフォローしていません'],
    ['followers', 'まだフォロワーはいません'],
  ])('%s が0件なら「%s」', async (list, message) => {
    fetchList.mockResolvedValue(page([]))

    const { wrapper } = await mountScreen(`/users/taro/${list}`)

    expect(wrapper.text()).toContain(message)
  })

  it('ないユーザーは「このアカウントは存在しません」', async () => {
    fetchList.mockRejectedValue(new ApiError(404, 'USER_NOT_FOUND', 'このアカウントは存在しません'))

    const { wrapper } = await mountScreen('/users/nobody/followers')

    expect(wrapper.text()).toContain('このアカウントは存在しません')
  })

  it('ほかの失敗は「読み込みに失敗しました」で、もう一度読める', async () => {
    fetchList.mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))

    const { wrapper } = await mountScreen('/users/taro/following')
    expect(wrapper.text()).toContain('読み込みに失敗しました')
    await click('[data-test="reload"]')

    expect(wrapper.text()).toContain('花子')
  })
})
