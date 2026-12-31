import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { body, click } from '@/shared/__tests__/mountScreen'
import { stubBrowserForVuetify } from '@/shared/__tests__/browserStubs'
import { book } from '@/features/books/__tests__/fixtures'
import ArticlePreview from '../ArticlePreview.vue'
import { emptyDraft, toPreview } from '../articleForm'
import { articleDetail } from './fixtures'
import { checkArticleRenderErrors } from './renderErrors'

describe('記事のプレビュー', () => {
  checkArticleRenderErrors()
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)
  it('空のブロックを出さず、空の題名を「（題名なし）」にする', async () => {
    const draft = emptyDraft()
    draft.blocks.push({ id: 123, type: 'paragraph', text: ' 文 ' })
    const { wrapper } = await mountPart(ArticlePreview, { article: toPreview(draft), book: null })
    expect(wrapper.get('[data-test="article-title"]').text()).toBe('（題名なし）')
    expect(wrapper.findAll('[data-test="block-paragraph"]')).toHaveLength(1)
    expect(wrapper.get('[data-test="article-body"]').text()).toBe('文')
  })
  it('HTML は題名・本文・本のすべてで文字として出し、本をリンクにしない', async () => {
    const text = '<b>x</b>'
    const { wrapper } = await mountPart(ArticlePreview, {
      article: articleDetail({ title: text, blocks: [{ type: 'paragraph', text }] }),
      book: { ...book, title: text },
    })
    expect(wrapper.get('[data-test="article-title"]').text()).toBe(text)
    expect(wrapper.get('[data-test="article-body"]').text()).toBe(text)
    expect(wrapper.text().match(/<b>x<\/b>/g)).toHaveLength(3)
    expect(wrapper.find('b').exists()).toBe(false)
    expect(wrapper.find('a[href^="/books/"]').exists()).toBe(false)
    expect(wrapper.find('article').exists()).toBe(false)
  })
  it('見出し画像・本文画像を押すと同じ並びで大きく出す', async () => {
    const article = articleDetail()
    const { wrapper } = await mountPart(ArticlePreview, { article, book: null })
    await wrapper.get('[data-test="block-image"] button').trigger('click')
    await vi.waitFor(() =>
      expect(body().get('img.large').attributes('src')).toBe(
        article.blocks.find((b) => b.type === 'image')!.imageUrl,
      ),
    )
    await click('[data-test="previous-image"]')
    expect(body().get('img.large').attributes('src')).toBe(article.headerImageUrl)
    await click('[data-test="close-viewer"]')
    const large = body().find('img.large')
    expect(large.exists() && large.isVisible()).toBe(false)
  })
})
