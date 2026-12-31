import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as groupsApi from '@/features/groups/groupsApi'
import { stubBrowserForVuetify } from '@/shared/__tests__/browserStubs'
import { body, click, mountScreen } from '@/shared/__tests__/mountScreen'
import { ApiError } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { deferred, openConfirms, theConfirm } from '@/features/posts/__tests__/postPlaceHelpers'
import type * as draftsApi from '../articleDraftsApi'
import type { ArticleDraftSummary } from '../articleDraftsApi'
import { draftSummary, savedDraft } from './fixtures'
import { checkArticleRenderErrors } from './renderErrors'

const drafts = vi.hoisted(() => ({
  fetchArticleDrafts: vi.fn<typeof draftsApi.fetchArticleDrafts>(),
  fetchArticleDraft: vi.fn<typeof draftsApi.fetchArticleDraft>(),
  createArticleDraft: vi.fn<typeof draftsApi.createArticleDraft>(),
  updateArticleDraft: vi.fn<typeof draftsApi.updateArticleDraft>(),
  deleteArticleDraft: vi.fn<typeof draftsApi.deleteArticleDraft>(),
}))

// 続きを書く画面へ移るテストのために、移り先が呼ぶ API も差し替える
vi.mock('@/features/groups/groupsApi')
vi.mock('@/features/comments/commentsApi')
vi.mock('@/features/posts/postsApi')
vi.mock('../articleDraftsApi', () => drafts)

const CONFIRM = 'この下書きを削除しますか？ 元には戻せません'
const DELETED = '下書きを削除しました'
const FAILED = '削除に失敗しました。時間をおいて再度お試しください'
const EMPTY = '下書きはありません'

const first = draftSummary({ id: 12, title: '一番目', updatedAt: '2025-12-28T12:05:00.000Z' })
const second = draftSummary({ id: 11, title: '二番目', updatedAt: '2025-12-27T12:05:00.000Z' })
const third = draftSummary({ id: 10, title: '三番目', updatedAt: '2025-12-26T12:05:00.000Z' })

const rows = () => body().findAll('[data-test="draft"]')
const linkOf = (id: number) =>
  body().get<HTMLAnchorElement>(`a[href="/articles/drafts/${id}/edit"]`)
const deleteButton = (index: number) =>
  rows()[index]!.get<HTMLButtonElement>('[data-test="delete-draft"]')
const ids = () => rows().map((row) => row.get('a').attributes('href')!.replace(/\D+/g, ''))

async function openList(items: ArticleDraftSummary[] = [first, second, third]) {
  drafts.fetchArticleDrafts.mockResolvedValue(items)
  return open()
}

async function open() {
  const mounted = await mountScreen('/articles/drafts')
  return { ...mounted, snackbar: useSnackbarStore(mounted.pinia) }
}

// 一覧が出るまで待つ（画面の部品は遅れて読まれる）
const listed = (count: number) => vi.waitFor(() => expect(rows()).toHaveLength(count))

async function answer(name: 'confirm' | 'cancel') {
  await theConfirm().get(`[data-test="${name}"]`).trigger('click')
  await flushPromises()
}

async function pressDelete(index: number) {
  const button = deleteButton(index)
  button.element.focus()
  await button.trigger('click')
  await flushPromises()
  return button.element
}

const focused = (element: () => Element) =>
  vi.waitFor(() => expect(document.activeElement).toBe(element()))

describe('ArticleDraftsPage（S-18 記事の下書き）', () => {
  checkArticleRenderErrors()
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.stubGlobal('innerWidth', 1280)
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([])
    drafts.fetchArticleDraft.mockResolvedValue(savedDraft({ id: 12, group: null }))
    drafts.deleteArticleDraft.mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  // 後片付けは後に登録したものから動く。差し替えを戻す前に、画面を外す
  enableAutoUnmount(afterEach)

  it('専用のルートで、開くたびに一覧を読む', async () => {
    const { router } = await openList()
    await listed(3)
    expect(router.currentRoute.value.name).toBe('article-drafts')
    expect(router.currentRoute.value.meta).toEqual({ title: '記事の下書き', back: true })
    expect(drafts.fetchArticleDrafts).toHaveBeenCalledTimes(1)
    await router.push('/search')
    await router.push('/articles/drafts')
    await listed(3)
    expect(drafts.fetchArticleDrafts).toHaveBeenCalledTimes(2)
  })

  it('届いた順に、題名・書き出し・保存した日時と、削除を出す', async () => {
    await openList()
    await listed(3)
    expect(ids()).toEqual(['12', '11', '10'])
    expect(rows()[0]!.element.closest('ul')).not.toBeNull()
    const link = linkOf(12)
    expect(link.text()).toContain('一番目')
    expect(link.text()).toContain(first.excerpt)
    expect(link.text()).toContain('2025年12月28日 21:05 に保存')
    const remove = deleteButton(0)
    expect(remove.text()).toBe('削除')
    expect(remove.attributes('aria-label')).toBe('削除：一番目')
    // 「削除」は、続きを書くリンクの外
    expect(remove.element.closest('a')).toBeNull()
  })

  it('題名が空なら「（題名なし）」。書き出しが空でも出せる', async () => {
    await openList([draftSummary({ id: 11, title: '', excerpt: '' })])
    await listed(1)
    expect(linkOf(11).text().replace(/\s+/g, '')).toBe('（題名なし）2025年12月28日21:05に保存')
    expect(deleteButton(0).attributes('aria-label')).toBe('削除：（題名なし）')
  })

  it('題名と書き出しの HTML は、ただの文字', async () => {
    await openList([draftSummary({ id: 11, title: '<b>x</b>', excerpt: '<img src=x>' })])
    await listed(1)
    expect(rows()[0]!.text()).toContain('<b>x</b>')
    expect(rows()[0]!.text()).toContain('<img src=x>')
    expect(rows()[0]!.find('b').exists()).toBe(false)
    expect(rows()[0]!.find('img').exists()).toBe(false)
  })

  it('押すと、その下書きの続きを書く画面へ', async () => {
    const { router } = await openList()
    await listed(3)
    await linkOf(12).trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/articles/drafts/12/edit'))
    await vi.waitFor(() => expect(body().find('input[name="title"]').exists()).toBe(true))
    expect(drafts.fetchArticleDraft).toHaveBeenCalledExactlyOnceWith(12)
  })

  it('読み込み中はスケルトンで、「下書きはありません」を出さない', async () => {
    const pending = deferred<ArticleDraftSummary[]>()
    drafts.fetchArticleDrafts.mockReturnValue(pending.promise)
    await open()
    await vi.waitFor(() => expect(body().find('.v-skeleton-loader').exists()).toBe(true))
    expect(body().text()).not.toContain(EMPTY)
    pending.resolve([first])
    await listed(1)
    expect(body().find('.v-skeleton-loader').exists()).toBe(false)
  })

  it('0件なら「下書きはありません」', async () => {
    await openList([])
    await vi.waitFor(() => expect(body().text()).toContain(EMPTY))
    expect(rows()).toHaveLength(0)
  })

  it('読み込みに失敗したら、もう一度読み込める', async () => {
    drafts.fetchArticleDrafts
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', '内部の文'))
      .mockResolvedValue([first])
    await open()
    await vi.waitFor(() => expect(body().text()).toContain('読み込みに失敗しました'))
    expect(body().text()).not.toContain(EMPTY)
    expect(body().text()).not.toContain('内部の文')
    const reload = body()
      .findAll('button')
      .find((button) => button.text() === 'もう一度読み込む')!
    await reload.trigger('click')
    await listed(1)
    expect(drafts.fetchArticleDrafts).toHaveBeenCalledTimes(2)
    expect(body().text()).not.toContain('読み込みに失敗しました')
  })

  describe('削除', () => {
    it('確認を出し、キャンセルなら消さず、押した「削除」へ戻る', async () => {
      await openList()
      await listed(3)
      const pressed = await pressDelete(1)
      expect(theConfirm().text()).toContain(CONFIRM)
      expect(theConfirm().get('[data-test="confirm"]').text()).toBe('削除する')
      expect(theConfirm().get('[data-test="cancel"]').text()).toBe('キャンセル')
      await answer('cancel')
      expect(drafts.deleteArticleDraft).not.toHaveBeenCalled()
      expect(rows()).toHaveLength(3)
      await focused(() => pressed)
    })

    it('消せたら一覧から外して知らせる', async () => {
      const { snackbar } = await openList()
      await listed(3)
      await pressDelete(1)
      await answer('confirm')
      expect(drafts.deleteArticleDraft).toHaveBeenCalledExactlyOnceWith(11)
      expect(ids()).toEqual(['12', '10'])
      expect(snackbar.message).toBe(DELETED)
      expect(openConfirms()).toHaveLength(0)
    })

    it('もう消えていた（404）ときも、一覧から外して同じ知らせ', async () => {
      drafts.deleteArticleDraft.mockRejectedValue(
        new ApiError(404, 'DRAFT_NOT_FOUND', 'この下書きは見つかりません'),
      )
      const { snackbar } = await openList()
      await listed(3)
      await pressDelete(1)
      await answer('confirm')
      expect(ids()).toEqual(['12', '10'])
      expect(snackbar.message).toBe(DELETED)
      expect(openConfirms()).toHaveLength(0)
    })

    it('500 は確認を閉じて文を出し、一覧はそのまま。押した「削除」へ戻る', async () => {
      drafts.deleteArticleDraft.mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', '内部の文'))
      const { snackbar } = await openList()
      await listed(3)
      const pressed = await pressDelete(1)
      await answer('confirm')
      expect(openConfirms()).toHaveLength(0)
      expect(snackbar.message).toBe(FAILED)
      expect(ids()).toEqual(['12', '11', '10'])
      await focused(() => pressed)
    })

    it('続けて押しても、送るのは1回', async () => {
      const pending = deferred<void>()
      drafts.deleteArticleDraft.mockReturnValue(pending.promise)
      await openList()
      await listed(3)
      await pressDelete(0)
      const confirm = theConfirm().get('[data-test="confirm"]')
      await confirm.trigger('click')
      await confirm.trigger('click')
      await flushPromises()
      expect(drafts.deleteArticleDraft).toHaveBeenCalledExactlyOnceWith(12)
      pending.resolve()
      await flushPromises()
      expect(ids()).toEqual(['11', '10'])
    })

    it('消したら、次の1件のリンクへフォーカス', async () => {
      await openList()
      await listed(3)
      await pressDelete(1)
      await answer('confirm')
      await focused(() => linkOf(10).element)
      expect(ids()).toEqual(['12', '10'])
    })

    it('最後の1件を消したら、前の1件のリンクへフォーカス', async () => {
      await openList()
      await listed(3)
      await pressDelete(2)
      await answer('confirm')
      await focused(() => linkOf(11).element)
      expect(ids()).toEqual(['12', '11'])
    })

    it('0件になったら、「下書きはありません」へフォーカス', async () => {
      await openList([first])
      await listed(1)
      await pressDelete(0)
      await answer('confirm')
      expect(rows()).toHaveLength(0)
      await vi.waitFor(() => {
        expect(document.activeElement?.textContent?.trim()).toBe(EMPTY)
        expect(document.activeElement?.getAttribute('tabindex')).toBe('-1')
      })
    })
  })

  it('一覧の上で「削除」を押しただけでは、続きを書く画面へ移らない', async () => {
    const { router } = await openList()
    await listed(3)
    await click('[data-test="delete-draft"]')
    expect(router.currentRoute.value.path).toBe('/articles/drafts')
    expect(theConfirm().text()).toContain(CONFIRM)
  })
})
