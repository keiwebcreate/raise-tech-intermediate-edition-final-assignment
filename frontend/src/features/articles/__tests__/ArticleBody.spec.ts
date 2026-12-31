import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArticleBlock } from '../articlesApi'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { mountPart } from '../../posts/__tests__/mountPosts'
import ArticleBody from '../ArticleBody.vue'
import { articleDetail } from './fixtures'

describe('ArticleBody', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('5種類のブロックを意味のある要素で、届いた順に出す', async () => {
    const { wrapper } = await mountPart(ArticleBody, { article: articleDetail() })
    const root = wrapper.get('[data-test="article-body"]')
    expect(
      root
        .findAll('[data-test^="block-"]')
        .map((block) => [block.element.tagName, block.attributes('data-test')]),
    ).toEqual([
      ['H3', 'block-heading'],
      ['P', 'block-paragraph'],
      ['BLOCKQUOTE', 'block-quote'],
      ['UL', 'block-list'],
      ['FIGURE', 'block-image'],
      ['FIGURE', 'block-image'],
    ])
    expect(root.get('h3').text()).toBe('読んだきっかけ #見出し')
    expect(root.get('blockquote').element.textContent).toBe('みんなで夜を歩く。\n#引用')
    expect(root.findAll('li').map((li) => li.text())).toEqual(['歩くこと #散歩', '話すこと #会話'])
    expect(root.findAll('figcaption').map((caption) => caption.text())).toEqual([
      '読書会のメモ #説明',
    ])
    expect(root.findAll('figure')[1]!.find('figcaption').exists()).toBe(false)
    expect(wrapper.find('article').exists()).toBe(false)
  })

  it('段落・引用・箇条書きだけをハッシュタグのリンクにする', async () => {
    const { wrapper } = await mountPart(ArticleBody, { article: articleDetail() })
    expect(wrapper.findAll('a').map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['#読書会', `/hashtags/${encodeURIComponent('読書会')}`],
      ['#引用', `/hashtags/${encodeURIComponent('引用')}`],
      ['#散歩', `/hashtags/${encodeURIComponent('散歩')}`],
      ['#会話', `/hashtags/${encodeURIComponent('会話')}`],
    ])
    expect(wrapper.find('h3 a, figcaption a').exists()).toBe(false)
  })

  it('段落の前後の空白と改行を、一字も増やさず残す', async () => {
    const text = '  読了\n\n#読書会　と #SF \n '
    const { wrapper } = await mountPart(ArticleBody, {
      article: articleDetail({ blocks: [{ type: 'paragraph', text }] }),
    })
    expect(wrapper.get('[data-test="block-paragraph"]').element.textContent).toBe(text)
  })

  it('HTMLと URL は、どの文字の欄でもただの文字として表示する', async () => {
    const text = '<b>x</b> https://example.com/'
    const image = articleDetail().blocks[4]!
    if (image.type !== 'image') throw new Error('画像の見本が必要')
    const { wrapper } = await mountPart(ArticleBody, {
      article: articleDetail({
        blocks: [
          { type: 'heading', text },
          { type: 'paragraph', text },
          { type: 'quote', text },
          { type: 'list', items: [text] },
          { ...image, caption: text },
        ],
      }),
    })
    for (const selector of ['h3', 'p', 'blockquote', 'li', 'figcaption']) {
      expect(wrapper.get(selector).text()).toBe(text)
    }
    expect(wrapper.find('b,a').exists()).toBe(false)
  })

  it.each([true, false])(
    '本文の2枚目を押すと全画像中の正しい番号（見出しあり=%s）',
    async (header) => {
      const article = articleDetail(header ? {} : { headerImageKey: null, headerImageUrl: null })
      const { wrapper } = await mountPart(ArticleBody, { article })
      const buttons = wrapper.findAll('[data-test="article-image"]')
      expect(buttons.map((button) => button.get('img').attributes('alt'))).toEqual(
        header ? ['画像2', '画像3'] : ['画像1', '画像2'],
      )
      await buttons[1]!.trigger('click')
      expect(wrapper.emitted('show')).toEqual([[header ? 2 : 1, expect.any(Event)]])
    },
  )

  it('未知の種類は飛ばし、後ろの段落も表示する', async () => {
    const unknown = { type: 'future', text: '表示しない' } as unknown as ArticleBlock
    const { wrapper } = await mountPart(ArticleBody, {
      article: articleDetail({ blocks: [unknown, { type: 'paragraph', text: '残る段落' }] }),
    })
    expect(wrapper.text()).toBe('残る段落')
    expect(wrapper.findAll('[data-test^="block-"]')).toHaveLength(1)
  })
})
