import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body } from '../../../shared/__tests__/mountScreen'
import * as commentsApi from '../commentsApi'
import CommentSection from '../CommentSection.vue'
import { comment, myComment, reply } from './fixtures'

vi.mock('../commentsApi')
vi.mock('@/features/follows/followApi')

const fetchComments = vi.mocked(commentsApi.fetchComments)
const fetchReplies = vi.mocked(commentsApi.fetchReplies)
const createComment = vi.mocked(commentsApi.createComment)
const deleteComment = vi.mocked(commentsApi.deleteComment)

const serverError = () => new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE)
const gone = () => new ApiError(404, 'COMMENT_NOT_FOUND', 'このコメントは見つかりません')
const pageOf = (items: commentsApi.Comment[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
})

// 自分の返信
const myReply = (values: Partial<commentsApi.Comment> & { id: number }, parent = 1) =>
  myComment({ parentCommentId: parent, rootCommentId: 1, replyTo: comment().author, ...values })

describe('CommentSection（返信）', () => {
  const onCount = vi.fn<(delta: number) => void>()

  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchComments.mockResolvedValue(pageOf([comment({ id: 1, content: '親' })]))
    fetchReplies.mockResolvedValue(pageOf([]))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const open = () => mountPart(CommentSection, { postId: 5, onCount })

  // 見えているコメントの本文
  const texts = () =>
    body()
      .findAll('[data-test="comment-content"]')
      .filter((item) => item.isVisible())
      .map((item) => item.text())
  const box = (text: string) =>
    body()
      .findAll('[data-test="comment"]')
      .find((item) => item.get('[data-test="comment-content"]').text() === text)!
  const replyButton = (text: string) => box(text).get('[data-test="reply-button"]')
  const toggle = () => body().find('[data-test="toggle-replies"]')
  const replyForm = () => body().find('[data-test="reply-form"]')
  const replyInput = () => replyForm().get('textarea[name="content"]')
  const replyValue = () => (replyInput().element as HTMLTextAreaElement).value

  async function press(target: { trigger: (name: string) => Promise<void> }) {
    await target.trigger('click')
    await flushPromises()
  }
  async function esc(isComposing = false) {
    await replyInput().trigger('keydown', { key: 'Escape', isComposing })
    await flushPromises()
  }
  async function send(text: string) {
    await replyInput().setValue(text)
    await replyForm().get('form').trigger('submit')
    await flushPromises()
  }
  // いま開いている確認のダイアログ
  const dialog = () =>
    body()
      .findAll('[role="dialog"]')
      .filter((item) => item.classes().includes('v-overlay--active'))
      .at(-1)
  const confirmText = () => dialog()?.find('.v-card-text').text()
  async function answer(name: 'confirm' | 'cancel') {
    await press(dialog()!.get(`[data-test="${name}"]`))
  }

  describe('返信を開く', () => {
    const parent = comment({ id: 1, content: '親', replyCount: 1, threadReplyCount: 2 })
    const replies = [
      reply({ id: 11, content: '直接の返信', replyCount: 1 }),
      reply(
        {
          id: 12,
          content: '返信への返信',
          replyTo: { id: 3, username: 'jiro', displayName: '次郎', iconUrl: null },
        },
        1,
        11,
      ),
    ]

    beforeEach(() => {
      fetchComments.mockResolvedValue(pageOf([parent, comment({ id: 2, content: '返信なし' })]))
      fetchReplies.mockResolvedValue(pageOf(replies))
    })

    it('最初は閉じていて、下の返信がないコメントにはボタンがない', async () => {
      await open()

      expect(body().findAll('[data-test="toggle-replies"]')).toHaveLength(1)
      expect(toggle().text()).toBe('返信を表示（2件）')
      expect(toggle().attributes('aria-expanded')).toBe('false')
      expect(fetchReplies).not.toHaveBeenCalled()
      expect(texts()).toEqual(['親', '返信なし'])
    })

    it('開くと読み、閉じて開き直しても読み直さない', async () => {
      await open()

      await press(toggle())
      expect(fetchReplies).toHaveBeenCalledExactlyOnceWith(1, null)
      expect(toggle().text()).toBe('返信を隠す')
      expect(toggle().attributes('aria-expanded')).toBe('true')
      expect(texts()).toEqual(['親', '直接の返信', '返信への返信', '返信なし'])

      await press(toggle())
      expect(texts()).toEqual(['親', '返信なし'])
      await press(toggle())

      expect(texts()).toEqual(['親', '直接の返信', '返信への返信', '返信なし'])
      expect(fetchReplies).toHaveBeenCalledTimes(1)
    })

    it('「返信先」は、返信への返信にだけ出す', async () => {
      await open()

      await press(toggle())

      expect(box('直接の返信').text()).not.toContain('返信先')
      expect(box('返信への返信').text()).toContain('返信先：@jiro')
    })

    it('「返信」の数は、0 なら出さない', async () => {
      await open()

      expect(replyButton('親').text()).toBe('返信 1')
      expect(replyButton('返信なし').text()).toBe('返信')
    })

    it('続きは「さらに表示」で読む。失敗しても読んだ分は残る', async () => {
      fetchReplies
        .mockResolvedValueOnce(pageOf([replies[0]!], 'next'))
        .mockRejectedValueOnce(serverError())
        .mockResolvedValue(pageOf([replies[1]!]))
      await open()
      await press(toggle())
      const more = () => body().find('[data-test="more-replies"]')
      expect(more().text()).toBe('さらに表示')
      expect(more().attributes('aria-label')).toBe('返信をさらに表示')

      await press(more())
      expect(body().text()).toContain('読み込みに失敗しました')
      expect(texts()).toContain('直接の返信')
      await press(more())

      expect(fetchReplies).toHaveBeenLastCalledWith(1, 'next')
      expect(texts()).toEqual(['親', '直接の返信', '返信への返信', '返信なし'])
      expect(body().text()).not.toContain('読み込みに失敗しました')
      expect(more().exists()).toBe(false)
    })

    it('失敗したら、読み直せる', async () => {
      fetchReplies.mockRejectedValueOnce(serverError())
      await open()

      await press(toggle())
      expect(body().text()).toContain('読み込みに失敗しました')
      await press(body().get('[data-test="reload-replies"]'))

      expect(texts()).toContain('直接の返信')
      expect(body().text()).not.toContain('読み込みに失敗しました')
    })

    it('一番上のコメントが消されていたら、文言を出して一覧から外し、数を減らす', async () => {
      fetchReplies.mockRejectedValue(gone())
      await open()

      await press(toggle())

      expect(useSnackbarStore().message).toBe('このコメントは見つかりません')
      expect(texts()).toEqual(['返信なし'])
      expect(onCount).toHaveBeenCalledExactlyOnceWith(-1)
    })

    it('返信のハートを押して消されていたら、下の返信ごと外す。投稿の数は変えない', async () => {
      vi.mocked(commentsApi.likeComment).mockRejectedValue(gone())
      await open()
      await press(toggle())

      await press(box('直接の返信').get('[data-test="like"]'))

      expect(texts()).toEqual(['親', '返信なし'])
      expect(toggle().exists()).toBe(false)
      expect(onCount).not.toHaveBeenCalled()
    })
  })

  describe('数より多い返信が読めたとき', () => {
    beforeEach(() => {
      // 一覧を読んだあとに、ほかの人の返信が増えた
      fetchComments.mockResolvedValue(
        pageOf([comment({ id: 1, content: '親', replyCount: 1, threadReplyCount: 1 })]),
      )
      fetchReplies.mockResolvedValue(
        pageOf([myReply({ id: 11, content: '返信1' }), reply({ id: 12, content: '返信2' })]),
      )
      deleteComment.mockResolvedValue()
    })

    it('閉じたときの件数は、読めた数より少なくしない', async () => {
      await open()
      await press(toggle())

      await press(toggle())

      expect(toggle().text()).toBe('返信を表示（2件）')
    })

    it('自分の返信を消して数が 0 になっても、残りの返信は開き直せる', async () => {
      await open()
      await press(toggle())
      await press(box('返信1').get('[data-test="delete-comment"]'))
      await answer('confirm')

      await press(toggle())
      expect(toggle().text()).toBe('返信を表示（1件）')
      await press(toggle())

      expect(texts()).toEqual(['親', '返信2'])
    })
  })

  describe('返信の入力欄', () => {
    beforeEach(() => {
      fetchComments.mockResolvedValue(
        pageOf([comment({ id: 1, content: '親' }), myComment({ id: 2, content: '別の' })]),
      )
    })

    it('「返信」を押すと、すぐ下に開いて、カーソルが移る', async () => {
      await open()

      await press(replyButton('親'))

      expect(replyForm().text()).toContain('返信先：@hanako')
      expect(replyInput().attributes('aria-label')).toBe('返信')
      expect(replyForm().get('button[type="submit"]').text()).toBe('返信する')
      expect(replyForm().get('[data-test="cancel-reply"]').text()).toBe('キャンセル')
      await vi.waitFor(() => expect(document.activeElement).toBe(replyInput().element))
    })

    it.each(['', ' 　\n'])('書いていなければ（%o）、確かめずに別の欄へ移る', async (text) => {
      await open()
      await press(replyButton('親'))
      await replyInput().setValue(text)

      await press(replyButton('別の'))

      expect(body().findAll('[data-test="reply-form"]')).toHaveLength(1)
      expect(replyForm().text()).toContain('返信先：@taro')
      expect(dialog()).toBeUndefined()
    })

    it('書きかけで別の「返信」を押したら確かめる。やめれば残る', async () => {
      await open()
      await press(replyButton('親'))
      await replyInput().setValue('書きかけ')

      await press(replyButton('別の'))
      expect(confirmText()).toBe('編集内容を破棄しますか？')
      await answer('cancel')

      expect(replyForm().text()).toContain('返信先：@hanako')
      expect(replyValue()).toBe('書きかけ')
    })

    it('破棄したら、別の欄が空で開く', async () => {
      await open()
      await press(replyButton('親'))
      await replyInput().setValue('書きかけ')

      await press(replyButton('別の'))
      await answer('confirm')

      expect(replyForm().text()).toContain('返信先：@taro')
      expect(replyValue()).toBe('')
      await vi.waitFor(() => expect(document.activeElement).toBe(replyInput().element))
    })

    it.each([
      ['キャンセル', () => press(replyForm().get('[data-test="cancel-reply"]'))],
      ['Esc', () => esc()],
    ])('%s で閉じて、「返信」へフォーカスを戻す', async (_, close) => {
      await open()
      const button = replyButton('親').element
      await press(replyButton('親'))

      await close()

      expect(replyForm().exists()).toBe(false)
      await vi.waitFor(() => expect(document.activeElement).toBe(button))
    })

    it.each([
      ['キャンセル', () => press(replyForm().get('[data-test="cancel-reply"]'))],
      ['Esc', () => esc()],
    ])('書きかけで %s は確かめてから閉じる', async (_, close) => {
      await open()
      const button = replyButton('親').element
      await press(replyButton('親'))
      await replyInput().setValue('書きかけ')

      await close()
      expect(confirmText()).toBe('編集内容を破棄しますか？')
      expect(replyForm().exists()).toBe(true)
      await answer('confirm')

      expect(replyForm().exists()).toBe(false)
      await vi.waitFor(() => expect(document.activeElement).toBe(button))
    })

    it('日本語の変換中の Esc では閉じない', async () => {
      await open()
      await press(replyButton('親'))

      await esc(true)

      expect(replyForm().exists()).toBe(true)
    })

    it('Safari の、変換をやめる Esc（keyCode 229）でも閉じない', async () => {
      await open()
      await press(replyButton('親'))

      await replyInput().trigger('keydown', { key: 'Escape', keyCode: 229 })
      await flushPromises()

      expect(replyForm().exists()).toBe(true)
    })

    it('送っているあいだに別の所へ移ったら、フォーカスを奪わない', async () => {
      let resolve!: (value: commentsApi.Comment) => void
      createComment.mockReturnValue(new Promise((done) => (resolve = done)))
      await open()
      await press(replyButton('親'))
      await send('送る')
      const other = body().get('textarea[name="content"]').element as HTMLTextAreaElement
      other.focus()

      resolve(myReply({ id: 20, content: '送る' }))
      await flushPromises()

      expect(replyForm().exists()).toBe(false)
      expect(document.activeElement).toBe(other)
    })

    it('送っているあいだは閉じない', async () => {
      let resolve!: (value: commentsApi.Comment) => void
      createComment.mockReturnValue(new Promise((done) => (resolve = done)))
      await open()
      await press(replyButton('親'))
      await send('送る')

      await esc()
      await press(replyForm().get('[data-test="cancel-reply"]'))
      await press(replyButton('別の'))

      expect(replyForm().text()).toContain('返信先：@hanako')
      expect(dialog()).toBeUndefined()
      resolve(myReply({ id: 20, content: '送る' }))
      await flushPromises()
      expect(replyForm().exists()).toBe(false)
    })
  })

  describe('返信を書く', () => {
    it('返信も、失敗した同じ内容は同じ番号で送り直し、変更や成功のあとは新しい番号', async () => {
      createComment.mockRejectedValue(serverError())
      await open()
      await press(replyButton('親'))
      await send('本文')
      await send('本文')
      await send('直した本文')
      createComment.mockResolvedValue(myReply({ id: 20, content: '直した本文' }))
      await send('直した本文')
      await press(replyButton('親'))
      await send('直した本文')
      const inputs = createComment.mock.calls.map(([, input]) => input)
      const keys = inputs.map((input) => input.requestKey)
      expect(keys).toHaveLength(5)
      for (const key of keys) expect(key).toMatch(/^[0-9a-f]{32}$/)
      expect(keys[1]).toBe(keys[0])
      expect(keys[2]).not.toBe(keys[1])
      expect(keys[3]).toBe(keys[2])
      expect(keys[4]).not.toBe(keys[3])
      for (const input of inputs) expect(input.parentCommentId).toBe(1)
    })

    it('送ると欄が閉じ、返信が開いて出て、数が増える。投稿の数は変えない', async () => {
      createComment.mockResolvedValue(myReply({ id: 20, content: '自分の返信' }))
      await open()
      const button = replyButton('親').element
      await press(replyButton('親'))

      await send('自分の返信')

      expect(createComment).toHaveBeenCalledWith(5, {
        content: '自分の返信',
        parentCommentId: 1,
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(replyForm().exists()).toBe(false)
      expect(fetchReplies).toHaveBeenCalledExactlyOnceWith(1, null)
      expect(texts()).toEqual(['親', '自分の返信'])
      expect(replyButton('親').text()).toBe('返信 1')
      expect(toggle().text()).toBe('返信を隠す')
      await press(toggle())
      expect(toggle().text()).toBe('返信を表示（1件）')
      expect(onCount).not.toHaveBeenCalled()
      await vi.waitFor(() => expect(document.activeElement).toBe(button))
    })

    it('返信への返信は、その返信を返信先にする', async () => {
      fetchComments.mockResolvedValue(
        pageOf([comment({ id: 1, content: '親', replyCount: 1, threadReplyCount: 1 })]),
      )
      fetchReplies.mockResolvedValue(pageOf([reply({ id: 11, content: '返信1' })]))
      createComment.mockResolvedValue(myReply({ id: 20, content: '返信2' }, 11))
      await open()
      await press(toggle())
      await press(replyButton('返信1'))

      await send('返信2')

      expect(createComment).toHaveBeenCalledWith(5, {
        content: '返信2',
        parentCommentId: 11,
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(replyButton('返信1').text()).toBe('返信 1')
      expect(replyButton('親').text()).toBe('返信 1')
      await press(toggle())
      expect(toggle().text()).toBe('返信を表示（2件）')
    })

    it('開くための読み込みが失敗しても、書いた返信は出す', async () => {
      fetchReplies.mockRejectedValue(serverError())
      createComment.mockResolvedValue(myReply({ id: 20, content: '自分の返信' }))
      await open()
      await press(replyButton('親'))

      await send('自分の返信')

      expect(texts()).toEqual(['親', '自分の返信'])
      expect(body().text()).toContain('読み込みに失敗しました')
    })

    it('続きがあるときは「さらに表示」の下に出て、読むと1回だけ出る', async () => {
      const mine = myReply({ id: 20, content: '自分の返信' })
      fetchReplies
        .mockResolvedValueOnce(pageOf([reply({ id: 11, content: '返信1' })], 'next'))
        .mockResolvedValue(pageOf([reply({ id: 12, content: '返信2' }), mine]))
      createComment.mockResolvedValue(mine)
      await open()
      await press(replyButton('親'))
      await send('自分の返信')
      const more = body().get('[data-test="more-replies"]')
      expect(more.element.compareDocumentPosition(box('自分の返信').element)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      )

      await press(more)

      expect(texts()).toEqual(['親', '返信1', '返信2', '自分の返信'])
    })

    it.each([
      [
        new ApiError(404, 'PARENT_COMMENT_NOT_FOUND', '返信先のコメントは削除されました'),
        '返信先のコメントは削除されました',
      ],
      [serverError(), 'コメントに失敗しました。時間をおいて再度お試しください'],
    ])('失敗（%o）は欄の上に出し、書いた文を残す', async (error, message) => {
      createComment.mockRejectedValue(error)
      await open()
      await press(replyButton('親'))

      await send('残す文')

      expect(replyForm().get('[role="alert"]').text()).toContain(message)
      expect(replyValue()).toBe('残す文')
      expect(texts()).toEqual(['親'])
    })

    // 返信の中の欄に書いて、返信を隠す
    async function hideDraft() {
      fetchComments.mockResolvedValue(
        pageOf([
          comment({ id: 1, content: '親', threadReplyCount: 1 }),
          comment({ id: 2, content: '別の' }),
        ]),
      )
      fetchReplies.mockResolvedValue(pageOf([reply({ id: 11, content: '返信1' })]))
      await open()
      await press(toggle())
      await press(replyButton('返信1'))
      await replyInput().setValue('書きかけ')
    }

    it('隠した書きかけの破棄をやめたら、返信を開いて、その欄へ戻る', async () => {
      await hideDraft()
      await press(toggle())

      await press(replyButton('別の'))
      await answer('cancel')

      expect(toggle().attributes('aria-expanded')).toBe('true')
      expect(replyForm().isVisible()).toBe(true)
      await vi.waitFor(() => expect(document.activeElement).toBe(replyInput().element))
    })

    it('隠しているあいだに送るのに失敗したら、返信を開いて文言を見せる', async () => {
      let reject!: (error: Error) => void
      createComment.mockReturnValue(new Promise((_, fail) => (reject = fail)))
      await hideDraft()
      await replyForm().get('form').trigger('submit')
      await press(toggle())

      reject(serverError())
      await flushPromises()

      expect(toggle().attributes('aria-expanded')).toBe('true')
      expect(replyForm().isVisible()).toBe(true)
      expect(replyValue()).toBe('書きかけ')
    })

    it('「返信を隠す」では、書きかけは消えない', async () => {
      fetchComments.mockResolvedValue(
        pageOf([comment({ id: 1, content: '親', threadReplyCount: 1 })]),
      )
      fetchReplies.mockResolvedValue(pageOf([reply({ id: 11, content: '返信1' })]))
      await open()
      await press(toggle())
      await press(replyButton('返信1'))
      await replyInput().setValue('書きかけ')

      await press(toggle())
      await press(toggle())

      expect(replyValue()).toBe('書きかけ')
    })

    it('自分のコメントが続きに入って位置が変わっても、書きかけは消えない', async () => {
      const mine = myComment({ id: 9, content: '自分の' })
      fetchComments
        .mockResolvedValueOnce(pageOf([comment({ id: 1, content: '親' })], 'next'))
        .mockResolvedValue(pageOf([mine]))
      createComment.mockResolvedValue(mine)
      await open()
      await body().get('textarea[name="content"]').setValue('自分の')
      await body().get('form').trigger('submit')
      await flushPromises()
      await press(replyButton('自分の'))
      await replyInput().setValue('書きかけ')

      await press(body().get('[data-test="more-comments"]'))

      expect(replyValue()).toBe('書きかけ')
    })
  })

  describe('返信を消す', () => {
    beforeEach(() => {
      fetchComments.mockResolvedValue(
        pageOf([myComment({ id: 1, content: '親', replyCount: 1, threadReplyCount: 3 })]),
      )
      fetchReplies.mockResolvedValue(
        pageOf([
          myReply({ id: 11, content: '返信1', replyCount: 1 }),
          reply({ id: 12, content: '返信2' }, 1, 11),
          reply({ id: 13, content: '返信3' }),
        ]),
      )
      deleteComment.mockResolvedValue()
    })

    const remove = async (text: string) => {
      await press(box(text).get('[data-test="delete-comment"]'))
      await answer('confirm')
    }

    it('下の返信もまとめて外し、数を減らす。投稿の数は変えない', async () => {
      await open()
      await press(toggle())

      await press(box('返信1').get('[data-test="delete-comment"]'))
      expect(confirmText()).toBe('このコメントを削除しますか？ このコメントへの返信も消えます')
      await answer('confirm')

      expect(deleteComment).toHaveBeenCalledWith(11)
      expect(texts()).toEqual(['親', '返信3'])
      expect(replyButton('親').text()).toBe('返信')
      await press(toggle())
      expect(toggle().text()).toBe('返信を表示（1件）')
      expect(onCount).not.toHaveBeenCalled()
    })

    it('一番上を消すと、返信ごと外して、投稿の数を1つ減らす', async () => {
      await open()
      await press(toggle())

      await remove('親')

      expect(texts()).toEqual([])
      expect(onCount).toHaveBeenCalledExactlyOnceWith(-1)
      expect(body().text()).toContain('まだコメントはありません')
    })

    it.each(['返信1', '返信2', '親'])(
      '返信先（か、その上）の %s を消したら、入力欄も閉じる',
      async (text) => {
        fetchReplies.mockResolvedValue(
          pageOf([
            myReply({ id: 11, content: '返信1', replyCount: 1 }),
            myReply({ id: 12, content: '返信2' }, 11),
          ]),
        )
        await open()
        await press(toggle())
        await press(replyButton('返信2'))
        await replyInput().setValue('書きかけ')

        await remove(text)

        expect(replyForm().exists()).toBe(false)
        expect(dialog()).toBeUndefined()
      },
    )

    it('関係ない返信を消しても、入力欄は残る', async () => {
      await open()
      await press(toggle())
      await press(replyButton('返信3'))
      await replyInput().setValue('書きかけ')

      await remove('返信1')

      expect(replyValue()).toBe('書きかけ')
    })
  })
})
