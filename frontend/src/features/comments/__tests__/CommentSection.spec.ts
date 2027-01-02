import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as followApi from '@/features/follows/followApi'
import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import * as commentsApi from '../commentsApi'
import CommentSection from '../CommentSection.vue'
import { comment, myComment } from './fixtures'

vi.mock('../commentsApi')
vi.mock('@/features/follows/followApi')

const fetchComments = vi.mocked(commentsApi.fetchComments)
const createComment = vi.mocked(commentsApi.createComment)
const deleteComment = vi.mocked(commentsApi.deleteComment)

const serverError = () => new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE)
const gone = () => new ApiError(404, 'COMMENT_NOT_FOUND', 'このコメントは見つかりません')

describe('CommentSection（投稿の詳細のコメント欄）', () => {
  const onCount = vi.fn<(delta: number) => void>()

  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-27T02:03:00.000Z'))
    fetchComments.mockResolvedValue({ items: [], nextCursor: null })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const open = () => mountPart(CommentSection, { postId: 5, onCount })
  const comments = () => body().findAll('[data-test="comment"]')
  const texts = () =>
    body()
      .findAll('[data-test="comment-content"]')
      .map((item) => item.text())
  const empty = () => body().text().includes('まだコメントはありません')
  const pageOf = (items: commentsApi.Comment[], nextCursor: string | null = null) => ({
    items,
    nextCursor,
  })
  async function write(text: string) {
    await body().get('textarea[name="content"]').setValue(text)
    await body().get('form').trigger('submit')
    await flushPromises()
  }

  describe('読む', () => {
    it('古い順に、名前・ユーザー名・日時・本文を出す', async () => {
      fetchComments.mockResolvedValue(
        pageOf([comment({ id: 1, content: '1つ目' }), comment({ id: 2, content: '2つ目 #本' })]),
      )

      await open()

      expect(fetchComments).toHaveBeenCalledWith(5, null)
      expect(texts()).toEqual(['1つ目', '2つ目 #本'])
      const first = comments()[0]!
      expect(first.attributes('role')).toBe('group')
      expect(first.attributes('aria-label')).toBe('@hanako のコメント')
      for (const part of ['花子', '@hanako', '3分前']) expect(first.text()).toContain(part)
      expect(first.get('[title]').attributes('title')).toBe('2026年12月27日 11:00')
      expect(body().find('a[href^="/hashtags"]').exists()).toBe(false)
      expect(empty()).toBe(false)
    })

    it('C-14：コメントの @hanako を押すとプロフィールへ移る', async () => {
      fetchComments.mockResolvedValue(pageOf([comment()]))
      const { router } = await open()
      expect(comments()).toHaveLength(1)

      const username = comments()[0]!
        .findAll('a[href="/users/hanako"]')
        .find((link) => link.text() === '@hanako')
      expect(username?.text()).toBe('@hanako')
      await username!.trigger('click')
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/hanako'))
    })

    it('1件もなければ「まだコメントはありません」', async () => {
      await open()

      expect(empty()).toBe(true)
    })

    it('失敗したら、読み直せる', async () => {
      fetchComments
        .mockRejectedValueOnce(serverError())
        .mockResolvedValue(pageOf([comment({ content: '読めた' })]))

      await open()
      expect(body().text()).toContain('読み込みに失敗しました')
      expect(empty()).toBe(false)
      await click('[data-test="reload-comments"]')

      expect(texts()).toEqual(['読めた'])
      expect(body().text()).not.toContain('読み込みに失敗しました')
    })

    it('続きは「さらに表示」で読む。失敗しても一覧は残る', async () => {
      fetchComments
        .mockResolvedValueOnce(pageOf([comment({ id: 1, content: '1つ目' })], 'next'))
        .mockRejectedValueOnce(serverError())
        .mockResolvedValue(pageOf([comment({ id: 2, content: '2つ目' })]))

      await open()
      await click('[data-test="more-comments"]')
      expect(body().text()).toContain('読み込みに失敗しました')
      expect(texts()).toEqual(['1つ目'])
      await click('[data-test="more-comments"]')

      expect(fetchComments).toHaveBeenLastCalledWith(5, 'next')
      expect(texts()).toEqual(['1つ目', '2つ目'])
      expect(body().text()).not.toContain('読み込みに失敗しました')
      expect(body().find('[data-test="more-comments"]').exists()).toBe(false)
    })
  })

  describe('投稿が消されていた', () => {
    const missing = () => new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません')

    it('1ページ目で分かったら、その文言を出し、読み直すボタンは出さない', async () => {
      fetchComments.mockRejectedValue(missing())

      await open()

      expect(body().text()).toContain('この投稿は見つかりません')
      expect(body().text()).not.toContain('読み込みに失敗しました')
      expect(body().find('[data-test="reload-comments"]').exists()).toBe(false)
    })

    it('続きで分かったら、読んだ分は残して、その文言を出す', async () => {
      fetchComments
        .mockResolvedValueOnce(pageOf([comment({ content: '1つ目' })], 'next'))
        .mockRejectedValue(missing())
      await open()

      await click('[data-test="more-comments"]')

      expect(texts()).toEqual(['1つ目'])
      expect(body().text()).toContain('この投稿は見つかりません')
      expect(body().find('[data-test="more-comments"]').exists()).toBe(false)
    })
  })

  describe('親へ投稿の消失を知らせる', () => {
    it.each(['first', 'more'] as const)('%s の404だけで missing を1回出す', async (when) => {
      const failure = new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません')
      if (when === 'more') fetchComments.mockResolvedValueOnce(pageOf([comment()], 'next'))
      fetchComments.mockRejectedValue(failure)
      const { wrapper } = await open()
      if (when === 'more') await click('[data-test="more-comments"]')
      expect(wrapper.emitted('missing')).toEqual([[]])
    })
    it.each(['first', 'more'] as const)('%s の500では missing を出さない', async (when) => {
      if (when === 'more') fetchComments.mockResolvedValueOnce(pageOf([comment()], 'next'))
      fetchComments.mockRejectedValue(serverError())
      const { wrapper } = await open()
      if (when === 'more') await click('[data-test="more-comments"]')
      expect(wrapper.emitted('missing')).toBeUndefined()
      expect(body().text()).toContain('読み込みに失敗しました')
    })
    it('コメントを書いたときの404は missing を出さず、書いた文を残す', async () => {
      createComment.mockRejectedValue(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )
      const { wrapper } = await open()
      await write('写しておきたい文')
      expect(wrapper.emitted('missing')).toBeUndefined()
      expect(body().get<HTMLTextAreaElement>('textarea[name="content"]').element.value).toBe(
        '写しておきたい文',
      )
    })
  })

  describe('書く', () => {
    it('コメントの番号を API まで渡し、送り直しでは保ち、成功したら新しくする', async () => {
      createComment.mockRejectedValue(serverError())
      await open()
      await write('本文')
      await write('本文')
      await write('直した本文')
      createComment.mockResolvedValue(myComment({ id: 30, content: '直した本文' }))
      await write('直した本文')
      await write('直した本文')
      const keys = createComment.mock.calls.map(([, input]) => input.requestKey)
      expect(keys).toHaveLength(5)
      for (const key of keys) expect(key).toMatch(/^[0-9a-f]{32}$/)
      expect(keys[1]).toBe(keys[0])
      expect(keys[2]).not.toBe(keys[1])
      expect(keys[3]).toBe(keys[2])
      expect(keys[4]).not.toBe(keys[3])
    })

    it('送ると一番下に出て、投稿の数が1つ増え、入力欄は空になる', async () => {
      fetchComments.mockResolvedValue(pageOf([comment({ id: 1, content: '先の人' })]))
      createComment.mockResolvedValue(myComment({ id: 2, content: '自分の' }))
      await open()

      await write('自分の')

      expect(createComment).toHaveBeenCalledWith(5, {
        content: '自分の',
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(texts()).toEqual(['先の人', '自分の'])
      expect(onCount).toHaveBeenCalledExactlyOnceWith(1)
      expect((body().get('textarea[name="content"]').element as HTMLTextAreaElement).value).toBe('')
      expect(empty()).toBe(false)
    })

    it('続きがあるときは「さらに表示」の下に出て、読むと正しい順に1回だけ出る', async () => {
      const mine = myComment({ id: 9, content: '自分の' })
      fetchComments
        .mockResolvedValueOnce(pageOf([comment({ id: 1, content: '1つ目' })], 'next'))
        .mockResolvedValue(pageOf([comment({ id: 2, content: '2つ目' }), mine]))
      createComment.mockResolvedValue(mine)
      await open()

      await write('自分の')
      const more = body().get('[data-test="more-comments"]').element
      const written = comments()[1]!.element
      expect(more.compareDocumentPosition(written)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      await click('[data-test="more-comments"]')

      expect(texts()).toEqual(['1つ目', '2つ目', '自分の'])
    })

    it('失敗したら、文言を出して書いた文を残し、数は変えない', async () => {
      createComment.mockRejectedValue(serverError())
      await open()

      await write('残す文')

      expect(body().text()).toContain('コメントに失敗しました。時間をおいて再度お試しください')
      expect((body().get('textarea[name="content"]').element as HTMLTextAreaElement).value).toBe(
        '残す文',
      )
      expect(onCount).not.toHaveBeenCalled()
    })
  })

  describe('削除', () => {
    const confirmText = () => body().find('[role="dialog"] .v-card-text')
    const removeButton = () => body().find('[data-test="delete-comment"]')

    it('他の人のコメントには「削除」がなく、フォローのボタンが出る', async () => {
      fetchComments.mockResolvedValue(pageOf([comment()]))
      vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })

      await open()
      expect(removeButton().exists()).toBe(false)
      await click('button[aria-label="フォローする（@hanako）"]')

      expect(followApi.followUser).toHaveBeenCalledWith('hanako')
    })

    it('自分のコメントには「削除」があり、フォローのボタンはない', async () => {
      fetchComments.mockResolvedValue(pageOf([myComment()]))

      await open()

      expect(removeButton().text()).toBe('削除')
      expect(body().find('button[aria-label^="フォロー"]').exists()).toBe(false)
    })

    it.each([
      [0, 'このコメントを削除しますか？'],
      [2, 'このコメントを削除しますか？ このコメントへの返信も消えます'],
    ])('返信が %i 件のときの確認の文言', async (replyCount, message) => {
      fetchComments.mockResolvedValue(pageOf([myComment({ replyCount })]))
      await open()

      await click('[data-test="delete-comment"]')

      expect(confirmText().text()).toBe(message)
    })

    it('消すと一覧から外れ、数が1つ減り、コメント欄へフォーカスが戻る', async () => {
      fetchComments.mockResolvedValue(pageOf([myComment({ id: 3 })]))
      deleteComment.mockResolvedValue()
      const { wrapper } = await open()

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')

      expect(deleteComment).toHaveBeenCalledWith(3)
      expect(comments()).toHaveLength(0)
      expect(useSnackbarStore().message).toBe('コメントを削除しました')
      expect(onCount).toHaveBeenCalledExactlyOnceWith(-1)
      expect(empty()).toBe(true)
      await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.element))
    })

    it('やめたら残り、「削除」へフォーカスが戻る', async () => {
      fetchComments.mockResolvedValue(pageOf([myComment()]))
      await open()
      const button = removeButton().element as HTMLElement

      await click('[data-test="delete-comment"]')
      await click('[data-test="cancel"]')

      expect(deleteComment).not.toHaveBeenCalled()
      expect(comments()).toHaveLength(1)
      await vi.waitFor(() => expect(document.activeElement).toBe(button))
    })

    it('もう消えていたら、サーバーの文言を出して一覧から外し、数を減らす', async () => {
      fetchComments.mockResolvedValue(pageOf([myComment()]))
      deleteComment.mockRejectedValue(gone())
      await open()

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')

      expect(useSnackbarStore().message).toBe('このコメントは見つかりません')
      expect(comments()).toHaveLength(0)
      expect(onCount).toHaveBeenCalledExactlyOnceWith(-1)
    })

    it('失敗したら残して「削除に失敗しました」', async () => {
      fetchComments.mockResolvedValue(pageOf([myComment()]))
      deleteComment.mockRejectedValue(serverError())
      await open()

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')

      expect(useSnackbarStore().message).toBe('削除に失敗しました。時間をおいて再度お試しください')
      expect(comments()).toHaveLength(1)
      expect(onCount).not.toHaveBeenCalled()
    })

    it('消したコメントは、あとから届いた続きの中にあっても出さない', async () => {
      const mine = myComment({ id: 9 })
      fetchComments
        .mockResolvedValueOnce(pageOf([], 'next'))
        .mockResolvedValue(pageOf([comment({ id: 2 }), mine]))
      createComment.mockResolvedValue(mine)
      deleteComment.mockResolvedValue()
      await open()
      await write('自分の')

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')
      await click('[data-test="more-comments"]')

      expect(comments()).toHaveLength(1)
      expect(removeButton().exists()).toBe(false)
    })
  })

  describe('いいね', () => {
    it('読んだ値を出し、ハートを押すと数が増える', async () => {
      fetchComments.mockResolvedValue(pageOf([comment({ id: 7, likeCount: 2 })]))
      vi.mocked(commentsApi.likeComment).mockResolvedValue({ liked: true, likeCount: 3 })
      await open()
      expect(body().get('[data-test="like-count"]').text()).toBe('2')

      await click('[data-test="like"]')

      expect(commentsApi.likeComment).toHaveBeenCalledWith(7)
      expect(body().get('[data-test="like"]').attributes('aria-pressed')).toBe('true')
      expect(body().get('[data-test="like-count"]').text()).toBe('3')
    })

    it('数を押すと、いいねしたユーザーを読む', async () => {
      fetchComments.mockResolvedValue(pageOf([comment({ id: 7, likeCount: 2 })]))
      vi.mocked(commentsApi.fetchCommentLikes).mockRejectedValue(gone())
      await open()

      await click('[data-test="like-count"]')

      expect(commentsApi.fetchCommentLikes).toHaveBeenCalledWith(7, null)
      expect(body().text()).toContain('このコメントは見つかりません')
    })

    it('消されていたコメントのハートを押すと、一覧から外して数を減らす', async () => {
      fetchComments.mockResolvedValue(pageOf([comment({ id: 7 })]))
      vi.mocked(commentsApi.likeComment).mockRejectedValue(gone())
      await open()

      await click('[data-test="like"]')

      expect(comments()).toHaveLength(0)
      expect(useSnackbarStore().message).toBe('このコメントは見つかりません')
      expect(onCount).toHaveBeenCalledExactlyOnceWith(-1)
    })
  })
})
