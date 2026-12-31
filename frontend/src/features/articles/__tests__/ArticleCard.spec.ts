import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { mountPart } from '../../posts/__tests__/mountPosts'
import ArticleCard from '../ArticleCard.vue'
import { articleCard } from './fixtures'

describe('ArticleCard（記事の一覧）', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('印・題名・書き出し・サーバーからの読む時間と、名前の付いたリンク', async () => {
    const article = articleCard({ title: '<b>題名</b>', readingMinutes: 7 })
    const { wrapper } = await mountPart(ArticleCard, { postId: 133, article })
    expect(wrapper.get('[data-test="article-card"]').element.tagName).toBe('DIV')
    expect(wrapper.text()).toContain('記事')
    expect(wrapper.get('[data-test="article-title"]').element.tagName).toBe('P')
    expect(wrapper.get('[data-test="article-title"]').text()).toBe(article.title)
    expect(wrapper.get('[data-test="article-excerpt"]').text()).toBe(article.excerpt)
    expect(wrapper.text()).toContain('約7分で読めます')
    expect(wrapper.findAll('a')).toHaveLength(1)
    const link = wrapper.get('[data-test="read-more"]')
    expect(link.text()).toBe('続きを読む')
    expect(link.attributes('href')).toBe('/posts/133')
    expect(link.attributes('aria-label')).toBe(`続きを読む：${article.title}`)
    expect(wrapper.find('article').exists()).toBe(false)
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('b').exists()).toBe(false)
  })

  it('書き出しの HTML と URL は文字で出し、タグもリンクにしない', async () => {
    const excerpt = '<b>書き出し</b> https://example.com/ #読書'
    const { wrapper } = await mountPart(ArticleCard, {
      postId: 1,
      article: articleCard({ excerpt }),
    })
    const shown = wrapper.get('[data-test="article-excerpt"]')
    expect(shown.text()).toBe(excerpt)
    expect(shown.find('b,a').exists()).toBe(false)
  })

  it('見出し画像は飾りの img で、ボタンにしない', async () => {
    const article = articleCard()
    const { wrapper } = await mountPart(ArticleCard, { postId: 1, article })
    expect(wrapper.get('img').attributes()).toMatchObject({ src: article.headerImageUrl, alt: '' })
    expect(wrapper.get('img').element.closest('button')).toBeNull()
  })

  it('画像なしなら img を出さない', async () => {
    const { wrapper } = await mountPart(ArticleCard, {
      postId: 1,
      article: articleCard({ headerImageUrl: null }),
    })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('画像を表示できません')
  })

  it('読めない画像は文言にする', async () => {
    const { wrapper } = await mountPart(ArticleCard, { postId: 1, article: articleCard() })
    await wrapper.get('img').trigger('error')
    expect(wrapper.text()).toContain('画像を表示できません')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('空の書き出しは行を出さない', async () => {
    const { wrapper } = await mountPart(ArticleCard, {
      postId: 1,
      article: articleCard({ excerpt: '' }),
    })
    expect(wrapper.find('[data-test="article-excerpt"]').exists()).toBe(false)
  })
})
