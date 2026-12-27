import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { post } from '@/features/posts/__tests__/fixtures'
import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import * as likeApi from '../likeApi'
import LikeButton from '../LikeButton.vue'

vi.mock('../likeApi')

const likePost = vi.mocked(likeApi.likePost)
const unlikePost = vi.mocked(likeApi.unlikePost)

describe('LikeButton（ハートの行）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    likePost.mockResolvedValue({ liked: true, likeCount: 1 })
    unlikePost.mockResolvedValue({ liked: false, likeCount: 0 })
    vi.mocked(likeApi.fetchPostLikes).mockResolvedValue({ items: [], nextCursor: null })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const heart = () => body().get('[data-test="like"]')
  const counts = () => body().find('[data-test="like-count"]')

  it('0 のときは数を出さない。ハートは「いいね」で、押していない', async () => {
    await mountPart(LikeButton, { post: post() })

    expect(heart().attributes('aria-label')).toBe('いいね')
    expect(heart().attributes('aria-pressed')).toBe('false')
    expect(counts().exists()).toBe(false)
  })

  it('押すとすぐ赤と 1。もう一度で戻る', async () => {
    await mountPart(LikeButton, { post: post() })

    await click('[data-test="like"]')

    expect(heart().attributes('aria-pressed')).toBe('true')
    expect(heart().classes()).toContain('text-error')
    expect(heart().attributes('aria-label')).toBe('いいね') // 名前は変えない
    expect(counts().text()).toBe('1')
    expect(counts().attributes('aria-label')).toBe('1人がいいね。いいねしたユーザーを見る')

    await click('[data-test="like"]')

    expect(heart().attributes('aria-pressed')).toBe('false')
    expect(heart().classes()).not.toContain('text-error')
    expect(counts().exists()).toBe(false)
  })

  it('画面を離れても、最後に押した状態まで送る', async () => {
    let resolve!: (value: likeApi.LikeResult) => void
    likePost.mockReturnValue(new Promise((done) => (resolve = done)))
    const { wrapper } = await mountPart(LikeButton, { post: post({ id: 7 }) })

    await click('[data-test="like"]')
    await click('[data-test="like"]')
    wrapper.unmount()
    resolve({ liked: true, likeCount: 1 })
    await flushPromises()

    expect(unlikePost).toHaveBeenCalledWith(7)
  })

  it('数を押すと、一覧を開いて読む', async () => {
    await mountPart(LikeButton, { post: post({ id: 7, likeCount: 5 }) })
    expect(likeApi.fetchPostLikes).not.toHaveBeenCalled()

    await click('[data-test="like-count"]')

    expect(likeApi.fetchPostLikes).toHaveBeenCalledWith(7, null)
    expect(body().text()).toContain('いいねしたユーザー')
    expect(body().text()).toContain('まだいいねはありません')
  })

  it('一覧を閉じたら、数のボタンにフォーカスを戻す', async () => {
    await mountPart(LikeButton, { post: post({ likeCount: 5 }) })
    ;(counts().element as HTMLElement).focus()
    await click('[data-test="like-count"]')

    await click('[data-test="close-users"]')

    expect(document.activeElement).toBe(counts().element)
  })

  it('閉じたときに数のボタンがなくなっていたら、ハートへ戻す', async () => {
    const { wrapper } = await mountPart(LikeButton, { post: post({ likeCount: 1, liked: true }) })
    await click('[data-test="like-count"]')
    // 開いている間に、数が 0 になった
    await wrapper.setProps({ post: post({ likeCount: 0, liked: false }) })

    await click('[data-test="close-users"]')

    expect(document.activeElement).toBe(heart().element)
  })
})
