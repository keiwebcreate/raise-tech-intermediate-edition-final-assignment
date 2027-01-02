import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as postsApi from '@/features/posts/postsApi'
import { postDetail } from '@/features/posts/__tests__/fixtures'
import { ApiError } from '@/shared/api/errors'
import { book } from '@/features/books/__tests__/fixtures'
import type { ArticleBlock } from '../articlesApi'
import * as articlesApi from '../articlesApi'
import ArticleEditPage from '../ArticleEditPage.vue'
import { articleDetail, articlePost, articlePostDetail } from './fixtures'
import {
  prepareArticlePage,
  openEditor,
  body,
  click,
  blocks,
  buttonNamed,
  openGroup,
  openConfirms,
  deferred,
} from './editorHarness'

vi.mock('@/features/groups/groupsApi')
vi.mock('@/features/comments/commentsApi')
vi.mock('@/features/posts/postsApi')
vi.mock('../articlesApi', () => ({
  createArticle: vi.fn<typeof articlesApi.createArticle>(),
  updateArticle: vi.fn<typeof articlesApi.updateArticle>(),
}))

describe('ArticleEditPage（公開した記事の編集）', () => {
  prepareArticlePage()
  enableAutoUnmount(afterEach)
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('専用ルートで今の5種類を入れ、出す場所は文字だけ、保存するを出す', async () => {
    vi.mocked(postsApi.fetchPost).mockResolvedValue(articlePostDetail({ group: openGroup, book }))
    const { wrapper, router } = await openEditor('/articles/1/edit')
    expect(wrapper.findComponent(ArticleEditPage).exists()).toBe(true)
    expect(router.currentRoute.value.name).toBe('article-edit')
    expect(router.currentRoute.value.meta).toEqual({ ownBar: true, hideFab: true })
    expect(body().get<HTMLInputElement>('input[name="title"]').element.value).toBe(
      articleDetail().title,
    )
    expect(body().get('[data-test="fixed-place"]').text()).toBe('出す場所：SF 読書会')
    expect(body().find('[role="combobox"]').exists()).toBe(false)
    expect(body().get('[data-test="submit-article"]').text()).toBe('保存する')
    expect(body().text()).not.toContain('公開する')
    expect(body().text()).not.toContain('下書き保存')
    expect(body().text()).not.toContain('下書きの一覧')
    expect(blocks()).toHaveLength(6)
    expect(body().get<HTMLTextAreaElement>('textarea[name="blocks.3"]').element.value).toBe(
      '歩くこと #散歩\n話すこと #会話',
    )
    expect(body().get('[data-test="attached-book"]').text()).toContain(book.title)
  })
  it.each(['other', 'normal', '404', 'no-article'] as const)(
    '%s は見つかりませんにし、本文を一瞬も描かない',
    async (source) => {
      const secret = '表示してはいけない秘密の本文'
      const found = articlePostDetail({
        article: articleDetail({ title: secret, blocks: [{ type: 'paragraph', text: secret }] }),
      })
      if (source === '404')
        vi.mocked(postsApi.fetchPost).mockRejectedValue(
          new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
        )
      else
        vi.mocked(postsApi.fetchPost).mockResolvedValue(
          source === 'other'
            ? { ...found, mine: false }
            : source === 'normal'
              ? postDetail({ content: secret })
              : { ...found, article: null },
        )
      const rendered: string[] = []
      const observer = new MutationObserver((records) => {
        for (const record of records)
          for (const node of record.addedNodes) rendered.push(node.textContent ?? '')
      })
      observer.observe(document.body, { subtree: true, childList: true, characterData: true })
      try {
        await openEditor('/articles/1/edit', false)
        await vi.waitFor(() => expect(body().text()).toContain('この投稿は見つかりません'))
        expect(body().text()).not.toContain(secret)
        expect(body().find('input[name="title"]').exists()).toBe(false)
        expect(rendered.join('')).not.toContain(secret)
      } finally {
        observer.disconnect()
      }
    },
  )
  it.each(['unknown-block', '500'] as const)(
    '%s は読み込みの失敗にして編集を始めない',
    async (source) => {
      if (source === '500')
        vi.mocked(postsApi.fetchPost).mockRejectedValue(
          new ApiError(500, 'INTERNAL_ERROR', '内部の文'),
        )
      else
        vi.mocked(postsApi.fetchPost).mockResolvedValue(
          articlePostDetail({
            article: articleDetail({ blocks: [{ type: 'future' } as unknown as ArticleBlock] }),
          }),
        )
      await openEditor('/articles/1/edit', false)
      await vi.waitFor(() => expect(body().text()).toContain('読み込みに失敗しました'))
      expect(body().text()).toContain('もう一度読み込む')
      expect(body().find('input[name="title"]').exists()).toBe(false)
    },
  )
  it('題名だけ直したら title だけを送る。groupId・requestKey と未変更の画像を送らない', async () => {
    await openEditor('/articles/1/edit')
    await body().get('input[name="title"]').setValue('新しい題名')
    await click('[data-test="submit-article"]')
    expect(articlesApi.updateArticle).toHaveBeenCalledExactlyOnceWith(1, { title: '新しい題名' })
    expect(articlesApi.createArticle).not.toHaveBeenCalled()
  })
  it('見出し画像を外したときは headerImageKey: null だけを送る', async () => {
    await openEditor('/articles/1/edit')
    await buttonNamed('画像を外す').trigger('click')
    await click('[data-test="submit-article"]')
    expect(articlesApi.updateArticle).toHaveBeenCalledExactlyOnceWith(1, { headerImageKey: null })
  })
  it('本を外したときは bookId: null だけを送る', async () => {
    vi.mocked(postsApi.fetchPost).mockResolvedValue(articlePostDetail({ book }))
    await openEditor('/articles/1/edit')
    await click('[data-test="remove-book"]')
    await click('[data-test="submit-article"]')
    expect(articlesApi.updateArticle).toHaveBeenCalledExactlyOnceWith(1, { bookId: null })
  })
  it('ブロック変更では全文を送り、触っていない画像もキーだけで残す', async () => {
    const article = articleDetail()
    await openEditor('/articles/1/edit')
    await body().get('textarea[name="blocks.1"]').setValue('変更した本文')
    await click('[data-test="submit-article"]')
    const expected = article.blocks.map((b) =>
      b.type === 'image' ? { type: b.type, imageKey: b.imageKey, caption: b.caption } : b,
    )
    expected[1] = { type: 'paragraph', text: '変更した本文' }
    expect(articlesApi.updateArticle).toHaveBeenCalledExactlyOnceWith(1, { blocks: expected })
    const payload = vi.mocked(articlesApi.updateArticle).mock.calls[0]![1]
    expect(Object.keys(payload)).toEqual(['blocks'])
    for (const input of payload.blocks ?? []) {
      expect(Object.keys(input).sort()).toEqual(
        input.type === 'image'
          ? ['caption', 'imageKey', 'type']
          : input.type === 'list'
            ? ['items', 'type']
            : ['text', 'type'],
      )
    }
  })
  it('B-06：公開済み記事は異なるハッシュタグが101個なら保存前にエラーを出す', async () => {
    await openEditor('/articles/1/edit')
    const tags = Array.from({ length: 101 }, (_, index) => `#a${index + 1}`).join(' ')
    await body().get('textarea[name="blocks.1"]').setValue(tags)

    await click('[data-test="submit-article"]')

    expect(articlesApi.updateArticle).not.toHaveBeenCalled()
    expect(body().get('[data-test="blocks-error"]').text()).toBe(
      'ハッシュタグは1つの記事に100個までです',
    )
  })

  it('何も変えず保存すると API と文を出さず S-04 へ戻る', async () => {
    const { router, snackbar, events } = await openEditor('/articles/1/edit')
    await click('[data-test="submit-article"]')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/posts/1'))
    expect(articlesApi.updateArticle).not.toHaveBeenCalled()
    expect(snackbar.message).toBe('')
    expect(events).toEqual([])
    expect(openConfirms()).toHaveLength(0)
  })
  it.each([true, false])(
    '保存のあと文と updated、前の S-04 がある=%s なら戻る・なければ置きかえる',
    async (hasBack) => {
      const { router, snackbar, events } = await openEditor('/articles/1/edit')
      router.options.history.state.back = hasBack ? '/posts/1' : '/search'
      const back = vi.spyOn(router, 'back').mockImplementation(() => {})
      const replace = vi.spyOn(router, 'replace')
      const saved = articlePost({ article: { ...articleDetail(), title: '直した' } })
      vi.mocked(articlesApi.updateArticle).mockResolvedValue(saved)
      await body().get('input[name="title"]').setValue('直した')
      await click('[data-test="submit-article"]')
      expect(snackbar.message).toBe('記事を更新しました')
      expect(events).toEqual([{ type: 'updated', post: saved }])
      expect(openConfirms()).toHaveLength(0)
      expect(back).toHaveBeenCalledTimes(hasBack ? 1 : 0)
      expect(replace.mock.calls).toEqual(hasBack ? [] : [['/posts/1']])
      await vi.waitFor(() =>
        expect(router.currentRoute.value.path).toBe(hasBack ? '/articles/1/edit' : '/posts/1'),
      )
    },
  )
  it('記事1→記事2は読み直し、編集→新規では前の記事を残さない', async () => {
    const { router } = await openEditor('/articles/1/edit')
    vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(
      articlePostDetail({ id: 2, article: articleDetail({ title: '記事2の題名' }) }),
    )
    await router.push('/articles/2/edit')
    await vi.waitFor(() =>
      expect(body().get<HTMLInputElement>('input[name="title"]').element.value).toBe('記事2の題名'),
    )
    expect(postsApi.fetchPost).toHaveBeenLastCalledWith(2)
    await router.push('/articles/new')
    await vi.waitFor(() =>
      expect(body().get<HTMLInputElement>('input[name="title"]').element.value).toBe(''),
    )
    expect(blocks()).toHaveLength(1)
    expect(body().get<HTMLTextAreaElement>('textarea[name="blocks.0"]').element.value).toBe('')
  })
  it('記事1の読み込み中に記事2へ移ったら古い返事を使わない', async () => {
    const pending = deferred<postsApi.PostDetail>()
    vi.mocked(postsApi.fetchPost).mockReturnValueOnce(pending.promise)
    const { router } = await openEditor('/articles/1/edit', false)
    vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(
      articlePostDetail({ id: 2, article: articleDetail({ title: '記事2' }) }),
    )
    await router.push('/articles/2/edit')
    await vi.waitFor(() =>
      expect(body().get<HTMLInputElement>('input[name="title"]').element.value).toBe('記事2'),
    )
    pending.resolve(articlePostDetail({ article: articleDetail({ title: '古い記事1' }) }))
    await flushPromises()
    expect(body().get<HTMLInputElement>('input[name="title"]').element.value).toBe('記事2')
    expect(body().text()).not.toContain('古い記事1')
  })
})
