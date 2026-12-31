import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubBrowserForVuetify } from '@/shared/__tests__/browserStubs'
import { body } from '@/shared/__tests__/mountScreen'
import ImageViewer from '../ImageViewer.vue'
import { mountPart } from './mountPosts'
import type { Media } from '../postsApi'

const media = (id: number): Media => ({
  type: 'image',
  key: `images/${id}`,
  url: `https://s3.example/${id}.webp`,
})

describe('大きな画像を開いたまま枚数が減る', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)
  it('番号が外れたら close を1回だけ出し、黒い全画面を残さない', async () => {
    const { wrapper } = await mountPart(ImageViewer, { media: [media(1), media(2)], index: 1 })
    expect(body().get('img.large').attributes('src')).toBe(media(2).url)
    await wrapper.setProps({ media: [media(1)] })
    await flushPromises()
    expect(wrapper.emitted('close')).toEqual([[]])
    expect(body().find('[role="dialog"].v-overlay--active').exists()).toBe(false)
    await wrapper.setProps({ media: [] })
    expect(wrapper.emitted('close')).toEqual([[]])
  })
  it('番号が中に残るなら閉じず、その画像を出す', async () => {
    const { wrapper } = await mountPart(ImageViewer, { media: [media(1), media(2)], index: 0 })
    await wrapper.setProps({ media: [media(1)] })
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(body().get('img.large').attributes('src')).toBe(media(1).url)
    expect(body().get('[role="dialog"]').classes()).toContain('v-overlay--active')
  })
})
