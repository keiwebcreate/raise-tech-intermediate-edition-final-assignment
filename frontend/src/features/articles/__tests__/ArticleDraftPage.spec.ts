import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'
import * as groupEvents from '@/features/groups/groupEvents'
import * as groupsApi from '@/features/groups/groupsApi'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { me } from '@/shared/__tests__/mountScreen'
import ArticleNewPage from '../ArticleNewPage.vue'
import * as articlesApi from '../articlesApi'
import type { ArticleBlock, ArticleInput } from '../articlesApi'
import type * as draftsApi from '../articleDraftsApi'
import type { SavedArticleDraft } from '../articleDraftsApi'
import { savedDraft } from './fixtures'
import {
  prepareArticlePage,
  openEditor,
  writeArticle,
  body,
  click,
  blocks,
  buttonNamed,
  selectImage,
  submitButton,
  textOfFirstBlock,
  deferred,
  openGroup,
  approvalGroup,
  choosePlace,
  theConfirm,
  openConfirms,
} from './editorHarness'

const drafts = vi.hoisted(() => ({
  fetchArticleDrafts: vi.fn<typeof draftsApi.fetchArticleDrafts>(),
  fetchArticleDraft: vi.fn<typeof draftsApi.fetchArticleDraft>(),
  createArticleDraft: vi.fn<typeof draftsApi.createArticleDraft>(),
  updateArticleDraft: vi.fn<typeof draftsApi.updateArticleDraft>(),
  deleteArticleDraft: vi.fn<typeof draftsApi.deleteArticleDraft>(),
}))

vi.mock('@/features/groups/groupsApi')
vi.mock('@/features/comments/commentsApi')
vi.mock('@/features/posts/postsApi')
vi.mock('../articlesApi', () => ({
  createArticle: vi.fn<typeof articlesApi.createArticle>(),
  updateArticle: vi.fn<typeof articlesApi.updateArticle>(),
}))
vi.mock('../articleDraftsApi', () => drafts)

const DRAFT_URL = '/articles/drafts/9/edit'
const SAVED_TEXT = '2025年12月28日 21:05 に保存'
const LOST =
  'この下書きは見つかりません。もう一度「下書き保存」を押すと、新しい下書きとして保存します'
const LEAVE = '保存していない変更があります。破棄しますか？'
const NOT_POSTABLE =
  'このグループには投稿できません。「自分のタイムライン」に戻しました。ログインしている人全員が見られます'
const notFound = () => new ApiError(404, 'DRAFT_NOT_FOUND', 'この下書きは見つかりません')
const networkError = () => new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE)

// ---- サーバー役。送った中身から、返事を作る ----

type Sent = ArticleInput & { groupId?: number | null }

// 保存すると、画像のキーは drafts/{利用者ID}/… に変わる
const movedKey = (key: string) =>
  key.startsWith('drafts/1/') ? key : `drafts/1/${key.split('/').pop()}`
const movedUrl = (key: string) => `https://s3.example/${key}?signature=saved`

function savedFrom(id: number, input: Sent, before: SavedArticleDraft): SavedArticleDraft {
  // 空のブロックは取り除かれる
  const saved = input.blocks.flatMap<ArticleBlock>((block) => {
    if (block.type === 'image') {
      if (!block.imageKey) return []
      const key = movedKey(block.imageKey)
      return [{ type: 'image', imageKey: key, imageUrl: movedUrl(key), caption: block.caption }]
    }
    if (block.type === 'list') return block.items.length ? [block] : []
    return block.text.trim() ? [block] : []
  })
  const header = input.headerImageKey ? movedKey(input.headerImageKey) : null
  const sentGroup = [openGroup, approvalGroup].find((group) => group.id === input.groupId) ?? null
  return savedDraft({
    id,
    title: input.title,
    blocks: saved,
    headerImage: header ? { key: header, url: movedUrl(header) } : null,
    group: input.groupId === undefined ? before.group : sentGroup,
    book: input.bookId === null ? null : before.book,
  })
}

// サーバーに入っている下書き
let stored: SavedArticleDraft

const save = () => click('[data-test="save-draft"]')
const saveButton = () => body().get<HTMLButtonElement>('[data-test="save-draft"]')
const titleInput = () => body().get<HTMLInputElement>('input[name="title"]')
const savedAtText = () => {
  const found = body().find('[data-test="saved-at"]')
  return found.exists() ? found.text() : ''
}
const fieldValues = () =>
  blocks().map(
    (block) =>
      block.get<HTMLInputElement | HTMLTextAreaElement>('input[type="text"], textarea').element
        .value,
  )
const imageSources = () =>
  body()
    .findAll('img')
    .map((img) => img.attributes('src'))
const createdInput = (call = 0) => drafts.createArticleDraft.mock.calls[call]![0]
const updatedInput = (call = 0) => drafts.updateArticleDraft.mock.calls[call]![1]
const publishedInput = (call = 0) => vi.mocked(articlesApi.createArticle).mock.calls[call]![0]

async function movedTo(router: Router, path = DRAFT_URL) {
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe(path))
  await flushPromises()
}

const openDraft = () => openEditor(DRAFT_URL)

async function closeConfirm() {
  if (openConfirms().length) await theConfirm().get('[data-test="cancel"]').trigger('click')
  await flushPromises()
}

async function confirmPublish() {
  await click('[data-test="submit-article"]')
  await theConfirm().get('[data-test="confirm"]').trigger('click')
  await flushPromises()
}

// 離れようとすると聞かれる。キャンセルして残る
async function expectAsksOnLeave(router: Router, path: string) {
  const navigation = router.push('/search')
  await flushPromises()
  expect(theConfirm().text()).toContain(LEAVE)
  await theConfirm().get('[data-test="cancel"]').trigger('click')
  await navigation
  expect(router.currentRoute.value.path).toBe(path)
}

async function expectLeavesFreely(router: Router) {
  void router.push('/search')
  await flushPromises()
  expect(openConfirms()).toHaveLength(0)
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/search'))
}

describe('記事の下書き（保存・続きを書く・公開）', () => {
  prepareArticlePage()
  beforeEach(() => {
    stored = savedDraft({ group: null })
    drafts.fetchArticleDrafts.mockResolvedValue([])
    drafts.fetchArticleDraft.mockImplementation(async (id: number) => ({ ...stored, id }))
    drafts.createArticleDraft.mockImplementation(async (input: Sent) => {
      stored = savedFrom(9, input, savedDraft({ group: null }))
      return stored
    })
    drafts.updateArticleDraft.mockImplementation(async (id: number, input: Sent) => {
      stored = savedFrom(id, input, stored)
      return stored
    })
    drafts.deleteArticleDraft.mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  // 後片付けは後に登録したものから動く。差し替えを戻す前に、画面を外す
  enableAutoUnmount(afterEach)

  describe('下書き保存', () => {
    it('空のままでも保存できる。はじめは POST、2回目は PATCH で、下書きは1つ', async () => {
      const { router } = await openEditor()
      await save()
      expect(drafts.createArticleDraft).toHaveBeenCalledExactlyOnceWith({
        title: '',
        headerImageKey: null,
        blocks: [{ type: 'paragraph', text: '' }],
        bookId: null,
        groupId: null,
      })
      expect(Object.hasOwn(createdInput(), 'groupId')).toBe(true)
      await movedTo(router)
      expect(body().text()).not.toContain('題名を入力してください')
      expect(body().text()).not.toContain('本文を入力してください')
      await save()
      expect(drafts.updateArticleDraft).toHaveBeenCalledExactlyOnceWith(9, {
        title: '',
        headerImageKey: null,
        blocks: [{ type: 'paragraph', text: '' }],
        bookId: null,
        groupId: null,
      })
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
      expect(openConfirms()).toHaveLength(0)
      expect(articlesApi.createArticle).not.toHaveBeenCalled()
    })

    it('はじめての保存で URL が変わっても、同じ欄のまま。文・ID・空の段落が残り、読み直さない', async () => {
      const { router } = await openEditor()
      const replace = vi.spyOn(router, 'replace')
      await writeArticle('題名', '本文')
      await click('[data-test="add-paragraph"]')
      const title = titleInput().element
      const fields = body()
        .findAll('textarea[name]')
        .map((field) => field.element)
      const ids = blocks().map((block) => block.attributes('data-block-id'))
      await save()
      await movedTo(router)
      expect(replace).toHaveBeenCalledWith(DRAFT_URL)
      expect(router.currentRoute.value.name).toBe('article-draft-edit')
      expect(titleInput().element).toBe(title)
      const after = body().findAll('textarea[name]')
      expect(after).toHaveLength(fields.length)
      after.forEach((field, index) => expect(field.element).toBe(fields[index]))
      expect(blocks().map((block) => block.attributes('data-block-id'))).toEqual(ids)
      expect(titleInput().element.value).toBe('題名')
      expect(fieldValues()).toEqual(['本文', ''])
      expect(drafts.fetchArticleDraft).not.toHaveBeenCalled()
      expect(openConfirms()).toHaveLength(0)
    })

    it('保存した直後は聞かない', async () => {
      const { router } = await openEditor()
      await writeArticle()
      await save()
      await movedTo(router)
      await expectLeavesFreely(router)
      expect(router.currentRoute.value.path).toBe('/search')
    })

    it('保存のあと1文字打ってほかの画面へ移ると、URL が変わっていても確認が出る', async () => {
      const { router } = await openEditor()
      await writeArticle()
      await save()
      await movedTo(router)
      await titleInput().setValue('題名あ')
      await expectAsksOnLeave(router, DRAFT_URL)
      expect(titleInput().element.value).toBe('題名あ')
      const navigation = router.push('/search')
      await flushPromises()
      await theConfirm().get('[data-test="confirm"]').trigger('click')
      await navigation
      expect(router.currentRoute.value.path).toBe('/search')
    })

    it('画像を付けて保存すると、次の保存は返事のキーを送る。見出し画像も同じ', async () => {
      vi.mocked(postsApi.uploadImage)
        .mockResolvedValueOnce({ key: 'temporary/header.webp', url: 'https://s3.example/h' })
        .mockResolvedValueOnce({ key: 'temporary/one.webp', url: 'https://s3.example/1' })
        .mockResolvedValueOnce({ key: 'temporary/two.webp', url: 'https://s3.example/2' })
      const { router } = await openEditor()
      await buttonNamed('＋ 見出し画像を選ぶ').trigger('click')
      await selectImage()
      // 空の段落、画像、空の段落、画像
      await click('[data-test="add-image"]')
      await selectImage()
      await click('[data-test="add-paragraph"]')
      await click('[data-test="add-image"]')
      await selectImage()
      const ids = blocks().map((block) => block.attributes('data-block-id'))
      await save()
      expect(createdInput().headerImageKey).toBe('temporary/header.webp')
      expect(createdInput().blocks).toEqual([
        { type: 'paragraph', text: '' },
        { type: 'image', imageKey: 'temporary/one.webp', caption: '' },
        { type: 'paragraph', text: '' },
        { type: 'image', imageKey: 'temporary/two.webp', caption: '' },
      ])
      await movedTo(router)
      // 返事で取り除かれた空のブロックは、画面には残る
      expect(blocks().map((block) => block.attributes('data-block-id'))).toEqual(ids)
      expect(imageSources()).toEqual([
        movedUrl('drafts/1/header.webp'),
        movedUrl('drafts/1/one.webp'),
        movedUrl('drafts/1/two.webp'),
      ])
      await save()
      expect(updatedInput().headerImageKey).toBe('drafts/1/header.webp')
      expect(updatedInput().blocks).toEqual([
        { type: 'paragraph', text: '' },
        { type: 'image', imageKey: 'drafts/1/one.webp', caption: '' },
        { type: 'paragraph', text: '' },
        { type: 'image', imageKey: 'drafts/1/two.webp', caption: '' },
      ])
    })

    it.each(['image', 'heading'] as const)(
      '消した %s ブロックを保存すると、「元に戻す」は文字のブロックだけ残る',
      async (kind) => {
        const { router } = await openEditor()
        await writeArticle()
        await click(`[data-test="add-${kind}"]`)
        if (kind === 'image') await selectImage()
        else await body().get('input[name="blocks.1"]').setValue('消す見出し')
        await blocks()[1]!.get('[data-test="remove-block"]').trigger('click')
        await flushPromises()
        expect(body().find('[data-test="restore-block"]').exists()).toBe(true)
        await save()
        await movedTo(router)
        expect(body().find('[data-test="restore-block"]').exists()).toBe(kind === 'heading')
      },
    )

    it('返事を待つ間は欄・足す・画像・公開が押せず、続けて押しても1回だけ送る', async () => {
      const pending = deferred<SavedArticleDraft>()
      drafts.createArticleDraft.mockReturnValue(pending.promise)
      const { router } = await openEditor()
      await writeArticle()
      await click('[data-test="add-image"]') // 選ぶ窓を開いたまま、保存を押す
      await saveButton().trigger('click')
      await saveButton().trigger('click')
      await flushPromises()
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
      const disabled = [
        'input[name="title"]',
        'textarea[name="blocks.0"]',
        '[data-test="add-paragraph"]',
        '[data-test="add-heading"]',
        '[data-test="add-image"]',
        '[data-test="pick-header-image"]',
        '[data-test="attach-book"]',
        '[data-test="save-draft"]',
        '[data-test="submit-article"]',
      ]
      expect(
        disabled.filter((selector) => body().get(selector).attributes('disabled') === undefined),
      ).toEqual([])
      await selectImage()
      expect(postsApi.uploadImage).not.toHaveBeenCalled()
      expect(blocks()).toHaveLength(1)
      pending.resolve(
        savedDraft({
          title: '題名',
          blocks: [{ type: 'paragraph', text: '本文' }],
          group: null,
          book: null,
          headerImage: null,
        }),
      )
      await movedTo(router)
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
      expect(titleInput().attributes('disabled')).toBeUndefined()
      expect(submitButton().element.disabled).toBe(false)
    })

    it('「下書きを保存しました」と時刻を出し、フォーカスを「下書き保存」へ戻す', async () => {
      const { router, snackbar } = await openEditor()
      await writeArticle()
      expect(savedAtText()).toBe('')
      ;(document.activeElement as HTMLElement | null)?.blur()
      await save()
      await movedTo(router)
      expect(snackbar.message).toBe('下書きを保存しました')
      expect(savedAtText()).toBe(SAVED_TEXT)
      expect(body().get('[data-test="body-count"]').text()).toBe('本文 2 / 10,000')
      await vi.waitFor(() => expect(document.activeElement).toBe(saveButton().element))
    })

    it('101文字の題名は送らない', async () => {
      await openEditor()
      await writeArticle('あ'.repeat(101), '本文')
      await save()
      expect(body().text()).toContain('題名は100文字以内で入力してください')
      expect(drafts.createArticleDraft).not.toHaveBeenCalled()
    })

    it('10,001文字は「下書き保存」を押せず、送らない', async () => {
      await openEditor()
      await writeArticle('題名', '𠮷'.repeat(10_001))
      expect(saveButton().element.disabled).toBe(true)
      await save()
      expect(drafts.createArticleDraft).not.toHaveBeenCalled()
    })

    it('画像のないブロックは送らず、その画像の所へ移る', async () => {
      vi.mocked(postsApi.uploadImage).mockRejectedValue(networkError())
      await openEditor()
      await writeArticle()
      await click('[data-test="add-image"]')
      await selectImage()
      await save()
      expect(drafts.createArticleDraft).not.toHaveBeenCalled()
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(body().get('[data-test="pick-block-image"]').element),
      )
    })

    it('プレビュー中に誤りがあれば、書く欄へ戻る', async () => {
      await openEditor()
      await writeArticle('あ'.repeat(101), '本文')
      await click('[data-test="toggle-preview"]')
      expect(titleInput().isVisible()).toBe(false)
      await save()
      expect(titleInput().isVisible()).toBe(true)
      expect(body().find('[data-test="article-body"]').exists()).toBe(false)
      expect(drafts.createArticleDraft).not.toHaveBeenCalled()
    })

    it('blocks.1 の422は、2つ目のブロックに出る', async () => {
      drafts.createArticleDraft.mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '誤り', {
          'blocks.1': '見出しは100文字以内で入力してください',
        }),
      )
      const { router } = await openEditor()
      await writeArticle()
      await click('[data-test="add-heading"]')
      await body().get('input[name="blocks.1"]').setValue('二つ目')
      await save()
      expect(blocks()[0]!.text()).not.toContain('見出しは100文字以内で入力してください')
      expect(blocks()[1]!.text()).toContain('見出しは100文字以内で入力してください')
      expect(router.currentRoute.value.path).toBe('/articles/new')
    })

    it.each([
      [500, 'INTERNAL_ERROR', SAVE_FAILED_MESSAGE],
      [null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE],
    ] as const)('%s の失敗は文が残り、URL も変わらない', async (status, code, message) => {
      drafts.createArticleDraft.mockRejectedValue(
        new ApiError(status, code, status === 500 ? '内部の文' : message),
      )
      const { router } = await openEditor()
      await writeArticle()
      ;(document.activeElement as HTMLElement | null)?.blur()
      await save()
      expect(body().text()).toContain(message)
      expect(body().text()).not.toContain('内部の文')
      expect(titleInput().element.value).toBe('題名')
      expect(textOfFirstBlock()).toBe('本文')
      expect(router.currentRoute.value.path).toBe('/articles/new')
      expect(savedAtText()).toBe('')
      await vi.waitFor(() => expect(document.activeElement).toBe(saveButton().element))
      await save()
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(2)
    })

    it('返事の前に離れたら、知らせだけを出して行き先を変えない', async () => {
      const pending = deferred<SavedArticleDraft>()
      drafts.createArticleDraft.mockReturnValue(pending.promise)
      const { router, snackbar } = await openEditor()
      await writeArticle()
      await save()
      const replace = vi.spyOn(router, 'replace')
      const leaving = router.push('/search')
      await flushPromises()
      await theConfirm().get('[data-test="confirm"]').trigger('click')
      await leaving
      pending.resolve(savedDraft({ group: null }))
      await flushPromises()
      expect(router.currentRoute.value.path).toBe('/search')
      expect(replace).not.toHaveBeenCalledWith(DRAFT_URL)
      expect(snackbar.message).toBe('下書きを保存しました')
    })

    it('「破棄しますか？」を出している間に保存できたら、行こうとした画面へ移る', async () => {
      const pending = deferred<SavedArticleDraft>()
      drafts.createArticleDraft.mockReturnValue(pending.promise)
      const { router, snackbar } = await openEditor()
      await writeArticle()
      await save()
      const replace = vi.spyOn(router, 'replace')
      const leaving = router.push('/search')
      await flushPromises()
      expect(theConfirm().text()).toContain(LEAVE)
      pending.resolve(savedDraft({ group: null }))
      await leaving
      await movedTo(router, '/search')
      expect(replace).not.toHaveBeenCalledWith(DRAFT_URL)
      expect(openConfirms()).toHaveLength(0)
      expect(snackbar.message).toBe('下書きを保存しました')
    })

    it.each([
      [404, 'BOOK_NOT_FOUND', 'この本は見つかりません'],
      [409, 'USER_CHANGED', 'ログインしている利用者が変わりました'],
    ] as const)(
      '%i %s は文を出すだけ。次の保存も PATCH で同じ下書きに入る',
      async (status, code, message) => {
        const { router } = await openEditor()
        await writeArticle()
        await save()
        await movedTo(router)
        drafts.updateArticleDraft.mockRejectedValueOnce(new ApiError(status, code, message))
        await titleInput().setValue('直した題名')
        await save()
        expect(body().text()).toContain(message)
        expect(body().text()).not.toContain(LOST)
        expect(savedAtText()).toBe(SAVED_TEXT)
        expect(titleInput().element.value).toBe('直した題名')
        await save()
        expect(drafts.updateArticleDraft).toHaveBeenCalledTimes(2)
        expect(drafts.updateArticleDraft).toHaveBeenLastCalledWith(9, expect.anything())
        expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
      },
    )

    it('20件ある時は、文と、新しいタブで一覧を開くリンクを出す。次に送るときに消す', async () => {
      const message = '下書きは20件までです。いらない下書きを削除してください'
      drafts.createArticleDraft.mockRejectedValueOnce(
        new ApiError(409, 'DRAFT_LIMIT_REACHED', message),
      )
      await openEditor()
      await writeArticle()
      expect(body().find('[data-test="open-drafts-tab"]').exists()).toBe(false)
      await save()
      expect(body().text()).toContain(message)
      const link = body().get('[data-test="open-drafts-tab"]')
      expect(link.text()).toBe('下書きの一覧を新しいタブで開く')
      expect(link.attributes('href')).toBe('/articles/drafts')
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toContain('noopener')
      expect(titleInput().element.value).toBe('題名')
      expect(textOfFirstBlock()).toBe('本文')
      await save()
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(2)
      expect(body().find('[data-test="open-drafts-tab"]').exists()).toBe(false)
    })

    it('保存で下書きが消えていたら、文を残して知らせ、次の保存は新しく作る', async () => {
      const { router } = await openEditor()
      await writeArticle()
      await save()
      await movedTo(router)
      drafts.updateArticleDraft.mockRejectedValueOnce(notFound())
      await titleInput().setValue('直した題名')
      await save()
      expect(body().text()).toContain(LOST)
      expect(savedAtText()).toBe('')
      expect(titleInput().element.value).toBe('直した題名')
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
      await save()
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(2)
      expect(createdInput(1).title).toBe('直した題名')
      expect(drafts.updateArticleDraft).toHaveBeenCalledTimes(1)
      expect(body().text()).not.toContain(LOST)
    })

    it('グループに入っていないと断られたら、場所を読み直して赤い字を出し、自動で送り直さない', async () => {
      const refused = vi.spyOn(groupEvents, 'emitGroupRefused')
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
      drafts.createArticleDraft.mockRejectedValue(
        new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
      )
      await openEditor('/articles/new?group=5')
      await writeArticle()
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([])
      await save()
      expect(createdInput().groupId).toBe(5)
      expect(refused).toHaveBeenCalledExactlyOnceWith(5)
      expect(body().get('[data-test="place-dropped"]').isVisible()).toBe(true)
      expect(textOfFirstBlock()).toBe('本文')
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
    })

    it('返事を待つ間に別の人になったら、知らせも移動もしない', async () => {
      const pending = deferred<SavedArticleDraft>()
      drafts.createArticleDraft.mockReturnValue(pending.promise)
      const { router, auth, snackbar } = await openEditor()
      await writeArticle()
      await save()
      auth.user = { ...me, id: 2, username: 'hanako' }
      pending.resolve(savedDraft({ group: null }))
      await flushPromises()
      expect(snackbar.visible).toBe(false)
      expect(router.currentRoute.value.path).toBe('/articles/new')
    })

    it('帯は「下書きの一覧」「プレビュー」「下書き保存」「公開する」の順。一覧へ移る前に確認する', async () => {
      const { router } = await openEditor()
      const order = ['open-drafts', 'toggle-preview', 'save-draft', 'submit-article'].map(
        (name) => body().get(`[data-test="${name}"]`).element,
      )
      for (const [index, element] of order.slice(1).entries())
        expect(
          order[index]!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
      expect(body().get('[data-test="open-drafts"]').text()).toBe('下書きの一覧')
      expect(body().get('[data-test="open-drafts"]').attributes('href')).toBe('/articles/drafts')
      expect(saveButton().text()).toBe('下書き保存')
      await writeArticle()
      await click('[data-test="open-drafts"]')
      expect(theConfirm().text()).toContain(LEAVE)
      await theConfirm().get('[data-test="confirm"]').trigger('click')
      await movedTo(router, '/articles/drafts')
      expect(drafts.createArticleDraft).not.toHaveBeenCalled()
    })

    it('スマホでは「下書き保存」を帯に出し、「下書きの一覧」は「…」の中', async () => {
      vi.stubGlobal('innerWidth', 375)
      await openEditor()
      expect(saveButton().element.closest('.v-list')).toBeNull()
      expect(body().find('[data-test="open-drafts"]').exists()).toBe(false)
      await click('[data-test="editor-menu"]')
      const link = body().get('[data-test="open-drafts"]')
      expect(link.element.closest('.v-list')).not.toBeNull()
      expect(link.text()).toBe('下書きの一覧')
      expect(link.attributes('href')).toBe('/articles/drafts')
      expect(body().get('[data-test="toggle-preview"]').text()).toBe('プレビュー')
    })
  })

  describe('続きを書く', () => {
    it('中身・本・出す場所・時刻が入り、何も変えなければ離れても聞かない', async () => {
      stored = savedDraft()
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
      const { wrapper, router } = await openDraft()
      expect(wrapper.findComponent(ArticleNewPage).exists()).toBe(true)
      expect(router.currentRoute.value.name).toBe('article-draft-edit')
      expect(router.currentRoute.value.meta).toEqual({ ownBar: true, hideFab: true })
      expect(drafts.fetchArticleDraft).toHaveBeenCalledExactlyOnceWith(9)
      expect(titleInput().element.value).toBe('書きかけの題名')
      expect(fieldValues()).toEqual([
        '下書きの見出し',
        '下書きの段落',
        '下書きの引用',
        '一つ目\n二つ目',
        '下書きの画像',
      ])
      expect(imageSources()).toContain(stored.headerImage!.url)
      expect(imageSources()).toContain('https://s3.example/drafts/a.webp?signature=a')
      expect(body().get('[data-test="attached-book"]').text()).toContain(stored.book!.title)
      expect(body().get('.v-select__selection').text()).toContain('SF 読書会')
      expect(body().find('[data-test="place-dropped"]').exists()).toBe(false)
      expect(savedAtText()).toBe(SAVED_TEXT)
      expect(submitButton().text()).toBe('公開する')
      expect(saveButton().element.disabled).toBe(false)
      await expectLeavesFreely(router)
    })

    it('ブロックが0個の下書きは、空の段落1つで開き、そのまま離れても聞かない', async () => {
      stored = savedDraft({ title: '', blocks: [], headerImage: null, book: null, group: null })
      const { router } = await openDraft()
      expect(blocks()).toHaveLength(1)
      expect(textOfFirstBlock()).toBe('')
      await expectLeavesFreely(router)
    })

    it('出す場所だけを変えて離れると聞く', async () => {
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
      const { wrapper, router } = await openDraft()
      await choosePlace(wrapper, openGroup.name)
      await expectAsksOnLeave(router, DRAFT_URL)
      expect(body().get('.v-select__selection').text()).toContain(openGroup.name)
    })

    it('新しく保存したあとも、出す場所だけを変えて離れると聞く', async () => {
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
      const { wrapper, router } = await openEditor()
      await writeArticle()
      await save()
      await movedTo(router)
      await choosePlace(wrapper, openGroup.name)
      await expectAsksOnLeave(router, DRAFT_URL)
      expect(body().get('.v-select__selection').text()).toContain(openGroup.name)
    })

    it('まだ保存していない新規は、出す場所を変えただけでは聞かない', async () => {
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
      const { wrapper, router } = await openEditor()
      await choosePlace(wrapper, openGroup.name)
      await expectLeavesFreely(router)
      expect(router.currentRoute.value.path).toBe('/search')
    })

    it('404 は「この下書きは見つかりません」だけを出し、欄を出さない', async () => {
      drafts.fetchArticleDraft.mockRejectedValue(notFound())
      await openEditor(DRAFT_URL, false)
      await vi.waitFor(() => expect(body().text()).toContain('この下書きは見つかりません'))
      expect(body().text()).not.toContain('新しい下書きとして')
      expect(body().text()).not.toContain('読み込みに失敗しました')
      expect(body().find('input[name="title"]').exists()).toBe(false)
    })

    it.each(['500', 'unknown-block'] as const)(
      '%s は読み込みの失敗。もう一度読み込むと開く',
      async (source) => {
        if (source === '500')
          drafts.fetchArticleDraft.mockRejectedValueOnce(
            new ApiError(500, 'INTERNAL_ERROR', '内部の文'),
          )
        else
          drafts.fetchArticleDraft.mockResolvedValueOnce(
            savedDraft({ blocks: [{ type: 'future' } as unknown as ArticleBlock] }),
          )
        await openEditor(DRAFT_URL, false)
        await vi.waitFor(() => expect(body().text()).toContain('読み込みに失敗しました'))
        expect(body().text()).not.toContain('内部の文')
        expect(body().find('input[name="title"]').exists()).toBe(false)
        await buttonNamed('もう一度読み込む').trigger('click')
        await vi.waitFor(() => expect(body().find('input[name="title"]').exists()).toBe(true))
        expect(drafts.fetchArticleDraft).toHaveBeenCalledTimes(2)
        expect(titleInput().element.value).toBe('書きかけの題名')
      },
    )

    it('遅れて届いた前の下書きは使わない', async () => {
      const old = deferred<SavedArticleDraft>()
      drafts.fetchArticleDraft.mockImplementation((id: number) =>
        id === 9
          ? old.promise
          : Promise.resolve(savedDraft({ id: 10, title: '新しい下書き', group: null })),
      )
      const { router } = await openEditor(DRAFT_URL, false)
      await router.push('/articles/drafts/10/edit')
      await vi.waitFor(() => expect(body().find('input[name="title"]').exists()).toBe(true))
      old.resolve(savedDraft({ title: '古い下書き', group: null }))
      await flushPromises()
      expect(titleInput().element.value).toBe('新しい下書き')
      expect(body().text()).not.toContain('古い下書き')
    })

    it('下書き9から10へ移ると、中身が入れ替わる', async () => {
      drafts.fetchArticleDraft.mockImplementation(async (id: number) =>
        savedDraft({
          id,
          title: `下書き${id}`,
          group: null,
          blocks: [{ type: 'paragraph', text: `本文${id}` }],
        }),
      )
      const { router } = await openDraft()
      expect(titleInput().element.value).toBe('下書き9')
      await router.push('/articles/drafts/10/edit')
      await vi.waitFor(() => expect(titleInput().element.value).toBe('下書き10'))
      expect(fieldValues()).toEqual(['本文10'])
      expect(drafts.fetchArticleDraft).toHaveBeenLastCalledWith(10)
      expect(openConfirms()).toHaveLength(0)
      await save()
      expect(drafts.updateArticleDraft).toHaveBeenCalledExactlyOnceWith(10, expect.anything())
    })

    it('下書きから「記事を書く」へ移ると、空の新しい記事になる', async () => {
      const { router } = await openDraft()
      await router.push('/articles/new')
      await vi.waitFor(() => expect(titleInput().element.value).toBe(''))
      expect(fieldValues()).toEqual([''])
      expect(savedAtText()).toBe('')
      await save()
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
      expect(drafts.updateArticleDraft).not.toHaveBeenCalled()
    })
  })

  describe('出す場所（N-25）', () => {
    beforeEach(() => {
      stored = savedDraft()
    })

    it('抜けたグループの下書きは赤い字を出し、直して保存しても groupId を送らない', async () => {
      const { router } = await openDraft()
      expect(body().get('[data-test="place-dropped"]').text()).toBe(NOT_POSTABLE)
      await titleInput().setValue('直した題名')
      await save()
      expect(drafts.updateArticleDraft).toHaveBeenCalledExactlyOnceWith(
        9,
        expect.objectContaining({ title: '直した題名' }),
      )
      expect(Object.hasOwn(updatedInput(), 'groupId')).toBe(false)
      expect(body().get('[data-test="place-dropped"]').text()).toBe(NOT_POSTABLE)
      await save()
      expect(Object.hasOwn(updatedInput(1), 'groupId')).toBe(false)
      expect(drafts.createArticleDraft).not.toHaveBeenCalled()
      await expectLeavesFreely(router)
    })

    it('開いただけでは「変えた」にしない', async () => {
      const { router } = await openDraft()
      expect(body().find('[data-test="place-dropped"]').exists()).toBe(true)
      await expectLeavesFreely(router)
    })

    it('別のグループを選び直すと、その番号を送る', async () => {
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([approvalGroup])
      const { wrapper } = await openDraft()
      await choosePlace(wrapper, approvalGroup.name)
      await save()
      expect(updatedInput().groupId).toBe(8)
      expect(body().find('[data-test="place-dropped"]').exists()).toBe(false)
    })

    it('グループの一覧が読み込めないときは、下書きのグループのまま送る', async () => {
      vi.mocked(groupsApi.fetchPostableGroups).mockRejectedValue(
        new ApiError(500, 'INTERNAL_ERROR', '失敗'),
      )
      await openDraft()
      expect(body().text()).toContain('グループを読み込めませんでした')
      await titleInput().setValue('直した題名')
      await save()
      expect(updatedInput().groupId).toBe(5)
    })
  })

  describe('公開', () => {
    it.each([true, false])(
      'draftId・groupId・今の画面の中身を送る（グループの下書き=%s）',
      async (inside) => {
        stored = savedDraft(inside ? {} : { group: null })
        vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
        const { router } = await openDraft()
        await titleInput().setValue('保存していない題名')
        await body().get('textarea[name="blocks.1"]').setValue('保存していない直し')
        await click('[data-test="submit-article"]')
        expect(theConfirm().text()).toContain(
          `この記事を公開しますか？（出す場所：${inside ? openGroup.name : '自分のタイムライン'}）`,
        )
        await theConfirm().get('[data-test="confirm"]').trigger('click')
        await movedTo(router, '/posts/42')
        expect(articlesApi.createArticle).toHaveBeenCalledExactlyOnceWith({
          title: '保存していない題名',
          headerImageKey: 'drafts/1/header.webp',
          bookId: 7,
          blocks: [
            { type: 'heading', text: '下書きの見出し' },
            { type: 'paragraph', text: '保存していない直し' },
            { type: 'quote', text: '下書きの引用' },
            { type: 'list', items: ['一つ目', '二つ目'] },
            { type: 'image', imageKey: 'drafts/1/a.webp', caption: '下書きの画像' },
          ],
          groupId: inside ? 5 : null,
          draftId: 9,
          requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
        })
        expect(Object.hasOwn(publishedInput(), 'groupId')).toBe(true)
        expect(drafts.updateArticleDraft).not.toHaveBeenCalled()
        expect(drafts.createArticleDraft).not.toHaveBeenCalled()
        expect(drafts.deleteArticleDraft).not.toHaveBeenCalled()
        expect(openConfirms()).toHaveLength(0)
      },
    )

    it('書く画面で保存してから公開すると、その下書きの draftId を送る', async () => {
      const { router } = await openEditor()
      await writeArticle()
      await save()
      await movedTo(router)
      await confirmPublish()
      expect(publishedInput()).toMatchObject({ draftId: 9, groupId: null, title: '題名' })
      await movedTo(router, '/posts/42')
      expect(drafts.deleteArticleDraft).not.toHaveBeenCalled()
    })

    it('通信が切れて押し直すと、同じ requestKey', async () => {
      vi.mocked(articlesApi.createArticle).mockRejectedValue(networkError())
      await openDraft()
      await confirmPublish()
      await closeConfirm()
      await confirmPublish()
      expect(articlesApi.createArticle).toHaveBeenCalledTimes(2)
      expect(publishedInput(1).requestKey).toBe(publishedInput(0).requestKey)
      expect(publishedInput(1)).toMatchObject({ draftId: 9 })
    })

    it('下書きが消えていたら、文を残して知らせ、自動で送り直さない。次の保存は新しく作る', async () => {
      vi.mocked(articlesApi.createArticle).mockRejectedValue(notFound())
      const { router } = await openDraft()
      await confirmPublish()
      expect(body().text()).toContain(LOST)
      expect(openConfirms()).toHaveLength(0)
      expect(articlesApi.createArticle).toHaveBeenCalledTimes(1)
      expect(drafts.createArticleDraft).not.toHaveBeenCalled()
      expect(drafts.updateArticleDraft).not.toHaveBeenCalled()
      expect(titleInput().element.value).toBe('書きかけの題名')
      expect(savedAtText()).toBe('')
      // 何も打っていなくても、どこにも保存されていないので聞く
      await expectAsksOnLeave(router, DRAFT_URL)
      drafts.createArticleDraft.mockImplementation(async (input: Sent) =>
        savedFrom(10, input, stored),
      )
      const title = titleInput().element
      await save()
      expect(drafts.createArticleDraft).toHaveBeenCalledTimes(1)
      expect(createdInput()).toMatchObject({ title: '書きかけの題名', groupId: null })
      expect(drafts.updateArticleDraft).not.toHaveBeenCalled()
      await movedTo(router, '/articles/drafts/10/edit')
      expect(titleInput().element).toBe(title)
      expect(drafts.fetchArticleDraft).toHaveBeenCalledTimes(1)
      expect(body().text()).not.toContain(LOST)
      await expectLeavesFreely(router)
    })

    it('公開できたのに返事が途切れたあと、保存が404でも、もう一度の公開は同じ requestKey', async () => {
      vi.mocked(articlesApi.createArticle).mockRejectedValueOnce(networkError())
      drafts.updateArticleDraft.mockRejectedValue(notFound())
      const { router } = await openDraft()
      await confirmPublish()
      await closeConfirm()
      await save()
      expect(body().text()).toContain(LOST)
      await confirmPublish()
      expect(articlesApi.createArticle).toHaveBeenCalledTimes(2)
      expect(publishedInput(0)).toMatchObject({ draftId: 9 })
      expect(Object.hasOwn(publishedInput(1), 'draftId')).toBe(false)
      expect(publishedInput(1).requestKey).toBe(publishedInput(0).requestKey)
      expect(publishedInput(1)).toEqual(
        expect.objectContaining({ title: '書きかけの題名', groupId: null }),
      )
      await movedTo(router, '/posts/42')
      expect(drafts.deleteArticleDraft).not.toHaveBeenCalled()
    })
  })
})
