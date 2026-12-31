import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { mountPart } from '../../posts/__tests__/mountPosts'
import ArticleImage from '../ArticleImage.vue'

describe('ArticleImage', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it.each([0, 2])('番号 %i の画像を名前にして、押した Event を1回知らせる', async (index) => {
    const { wrapper } = await mountPart(ArticleImage, { url: 'https://s3.example/a.webp', index })
    const button = wrapper.get('[data-test="article-image"]')
    expect(button.element.tagName).toBe('BUTTON')
    expect(button.attributes('type')).toBe('button')
    expect(button.get('img').attributes()).toMatchObject({
      src: 'https://s3.example/a.webp',
      alt: `画像${index + 1}`,
    })
    await button.trigger('click')
    expect(wrapper.emitted('show')).toHaveLength(1)
    expect(wrapper.emitted('show')![0]![0]).toBeInstanceOf(Event)
    expect(wrapper.find('article').exists()).toBe(false)
  })

  it('読めない URL は文言にし、新しい URL は再び画像を読む', async () => {
    const { wrapper } = await mountPart(ArticleImage, {
      url: 'https://s3.example/a.webp?old',
      index: 0,
    })
    await wrapper.get('img').trigger('error')
    expect(wrapper.text()).toContain('画像を表示できません')
    expect(wrapper.find('img').exists()).toBe(false)
    await wrapper.setProps({ url: 'https://s3.example/a.webp?new' })
    expect(wrapper.get('img').attributes('src')).toBe('https://s3.example/a.webp?new')
    expect(wrapper.text()).not.toContain('画像を表示できません')
  })
})
