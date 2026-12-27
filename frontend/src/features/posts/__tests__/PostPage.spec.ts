import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitPostEvent } from '@/features/posts/postEvents'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { post } from './fixtures'

vi.mock('@/features/posts/postsApi')

describe('PostPage（S-04）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(postsApi.fetchPost).mockImplementation(async (id) =>
      post({ id, content: `投稿${id}` }),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('URL の番号の投稿を出し、別の番号に変わったら読み直す', async () => {
    const { wrapper, router } = await mountScreen('/posts/1')
    expect(postsApi.fetchPost).toHaveBeenCalledWith(1)
    expect(wrapper.text()).toContain('投稿1')

    await router.push('/posts/2')
    await flushPromises()

    expect(postsApi.fetchPost).toHaveBeenCalledWith(2)
    expect(wrapper.text()).toContain('投稿2')
    expect(wrapper.text()).not.toContain('投稿1')
  })

  it('ない投稿は「この投稿は見つかりません」', async () => {
    vi.mocked(postsApi.fetchPost).mockRejectedValue(
      new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
    )

    const { wrapper } = await mountScreen('/posts/99')

    expect(wrapper.text()).toContain('この投稿は見つかりません')
  })

  it('ほかの失敗は「読み込みに失敗しました」で、もう一度読める', async () => {
    vi.mocked(postsApi.fetchPost)
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
      .mockResolvedValue(post({ content: '読めた' }))

    const { wrapper } = await mountScreen('/posts/1')
    expect(wrapper.text()).toContain('読み込みに失敗しました')
    await click('[data-test="reload"]')

    expect(wrapper.text()).toContain('読めた')
  })

  it('直したという知らせで、表示を替える', async () => {
    const { wrapper } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'updated', post: post({ content: '直した' }) })
    await flushPromises()

    expect(wrapper.text()).toContain('直した')
  })

  it('消したら、ひとつ前の画面がなければホームへ', async () => {
    const { router } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'deleted', id: 1 })

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  it('ほかの投稿を消した知らせでは、動かない', async () => {
    const { router, wrapper } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'deleted', id: 2 })
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/posts/1')
    expect(wrapper.text()).toContain('投稿1')
  })
})
