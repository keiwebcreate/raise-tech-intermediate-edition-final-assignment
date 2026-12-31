import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { mountPart } from '../../posts/__tests__/mountPosts'
import ArticleHeading from '../ArticleHeading.vue'
import { articleDetail } from './fixtures'

describe('ArticleHeading', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('画像→h2の題名の順。押すと番号0と Event を1回知らせる', async () => {
    const article = articleDetail({ title: '<b>x</b> #題名' })
    const { wrapper } = await mountPart(ArticleHeading, { article })
    const title = wrapper.get('h2[data-test="article-title"]')
    expect(title.text()).toBe(article.title)
    expect(title.find('a,b').exists()).toBe(false)
    const image = wrapper.get('[data-test="article-image"]')
    expect(
      image.element.compareDocumentPosition(title.element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(image.get('img').attributes('src')).toBe(article.headerImageUrl)
    await image.trigger('click')
    expect(wrapper.emitted('show')).toEqual([[0, expect.any(Event)]])
    expect(wrapper.find('article').exists()).toBe(false)
  })

  it('見出し画像なしでも題名を出す', async () => {
    const article = articleDetail({ headerImageKey: null, headerImageUrl: null })
    const { wrapper } = await mountPart(ArticleHeading, { article })
    expect(wrapper.get('h2').text()).toBe(article.title)
    expect(wrapper.find('img,button').exists()).toBe(false)
  })
})
