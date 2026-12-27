import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import PostCard from '@/features/posts/PostCard.vue'
import PostMediaGrid from '@/features/posts/PostMediaGrid.vue'
import type { Media } from '@/features/posts/postsApi'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { post } from './fixtures'
import { mountPart } from './mountPosts'

const images = (count: number): Media[] =>
  Array.from({ length: count }, (_, i) => ({
    type: 'image',
    key: `posts/2026/12/${i}.webp`,
    url: `https://s3.example/${i}.webp`,
  }))

describe('投稿の画像の並びと大きな表示', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  // 大きな表示は body の下に出る
  const viewer = () => body().find('[role="dialog"] img.large')
  const press = async (key: string) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key }))
    await flushPromises()
  }

  it.each([1, 2, 3, 4])('%i枚を、画像の番号を名前にして並べる', async (count) => {
    const { wrapper } = await mountPart(PostMediaGrid, { media: images(count) })

    expect(wrapper.get('[data-test="media-grid"]').classes()).toContain(`count-${count}`)
    expect(wrapper.findAll('img').map((image) => image.attributes('alt'))).toEqual(
      Array.from({ length: count }, (_, i) => `画像${i + 1}`),
    )
  })

  it('押した画像を大きく表示し、ボタンと ← → で移る。端では先へ進まない', async () => {
    const { wrapper } = await mountPart(PostMediaGrid, { media: images(3) })

    await wrapper.findAll('[data-test="media"]')[1]?.trigger('click')
    await flushPromises()
    expect(viewer().attributes('src')).toBe(images(3)[1]?.url)

    await click('[data-test="next-image"]')
    expect(viewer().attributes('src')).toBe(images(3)[2]?.url)
    expect(body().find('[data-test="next-image"]').exists()).toBe(false)
    await press('ArrowRight')
    expect(viewer().attributes('src')).toBe(images(3)[2]?.url)

    await press('ArrowLeft')
    await press('ArrowLeft')
    expect(viewer().attributes('src')).toBe(images(3)[0]?.url)
    expect(body().find('[data-test="previous-image"]').exists()).toBe(false)
  })

  it.each([
    ['次の画像', 'next-image', 0, 'previous-image'],
    ['前の画像', 'previous-image', 1, 'next-image'],
  ])(
    '「%s」で端に着いてボタンが消えるときは、もう片方の矢印にフォーカスを移す',
    async (_name, pressed, start, other) => {
      const { wrapper } = await mountPart(PostMediaGrid, { media: images(2) })
      await wrapper.findAll('[data-test="media"]')[start]?.trigger('click')
      await flushPromises()
      body().get<HTMLElement>(`[data-test="${pressed}"]`).element.focus()

      await click(`[data-test="${pressed}"]`)

      expect(document.activeElement).toBe(body().get(`[data-test="${other}"]`).element)
    },
  )

  it('× で閉じると、押した画像にフォーカスを戻し、キーは効かなくなる', async () => {
    const { wrapper } = await mountPart(PostMediaGrid, { media: images(2) })
    const cell = wrapper.findAll('[data-test="media"]')[1]
    const removed = vi.spyOn(window, 'removeEventListener')

    await cell?.trigger('click')
    await flushPromises()
    await click('[data-test="close-viewer"]')

    expect(document.activeElement).toBe(cell?.element)
    expect(removed).toHaveBeenCalledWith('keydown', expect.any(Function))
  })

  it('読めない画像は、文言にする。URL が変われば、また試す', async () => {
    const { wrapper } = await mountPart(PostMediaGrid, { media: images(2) })

    await wrapper.findAll('img')[0]?.trigger('error')

    expect(wrapper.findAll('[data-test="media"]')[0]?.text()).toBe('画像を表示できません')
    await wrapper.setProps({
      media: images(2).map((item) => ({ ...item, url: `${item.url}?new` })),
    })
    expect(wrapper.findAll('img')).toHaveLength(2)
  })

  it('カードの画像を押しても、詳細へは移らない', async () => {
    const { wrapper, router } = await mountPart(PostCard, { post: post({ media: images(2) }) })

    await wrapper.get('[data-test="media"] img').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/search')
    expect(viewer().exists()).toBe(true)
  })

  it('画像のない投稿には、並びを出さない', async () => {
    const { wrapper } = await mountPart(PostCard, { post: post() })

    expect(wrapper.find('[data-test="media-grid"]').exists()).toBe(false)
  })
})
