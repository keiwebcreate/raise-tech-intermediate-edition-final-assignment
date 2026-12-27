import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body } from '../../../shared/__tests__/mountScreen'
import CommentForm from '../CommentForm.vue'

describe('CommentForm（コメントの入力欄）', () => {
  const send = vi.fn<(content: string, requestKey: string) => Promise<void>>()

  beforeEach(() => {
    send.mockReset().mockResolvedValue()
    stubBrowserForVuetify()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  const open = () =>
    mountPart(CommentForm, {
      label: 'コメント',
      placeholder: 'コメントを入力',
      submitLabel: 'コメントする',
      send,
    })
  const input = () => body().get('textarea[name="content"]')
  const button = () => body().get('button[type="submit"]')
  const value = () => (input().element as HTMLTextAreaElement).value
  async function submit() {
    await body().get('form').trigger('submit')
    await flushPromises()
  }

  it('名前と案内の文を付ける', async () => {
    await open()

    expect(input().attributes('aria-label')).toBe('コメント')
    expect(input().attributes('placeholder')).toBe('コメントを入力')
    expect(button().text()).toBe('コメントする')
  })

  it('失敗して同じ内容なら同じ番号、本文を直したら新しい番号', async () => {
    send.mockRejectedValue(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
    await open()
    await input().setValue('本文')
    await submit()
    await submit()
    await input().setValue('直した本文')
    await submit()
    const keys = send.mock.calls.map(([, key]) => key)
    expect(keys).toHaveLength(3)
    expect(keys[0]).toMatch(/^[0-9a-f]{32}$/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).toMatch(/^[0-9a-f]{32}$/)
    expect(keys[2]).not.toBe(keys[0])
  })

  it('送れたあと同じ文をもう一度書いたら新しい番号', async () => {
    await open()
    await input().setValue('本文')
    await submit()
    await input().setValue('本文')
    await submit()
    const keys = send.mock.calls.map(([, key]) => key)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toMatch(/^[0-9a-f]{32}$/)
    expect(keys[1]).toMatch(/^[0-9a-f]{32}$/)
    expect(keys[1]).not.toBe(keys[0])
  })

  it.each(['', ' 　\n '])('空（%o）は送れない', async (text) => {
    await open()

    await input().setValue(text)
    await submit()

    expect(button().attributes('disabled')).toBeDefined()
    expect(send).not.toHaveBeenCalled()
  })

  it('280文字と末尾の改行は送れて、送れたら空にする', async () => {
    await open()
    const text = `${'あ'.repeat(280)}\n`

    await input().setValue(text)
    expect(body().get('[data-test="remaining"]').text()).toBe('残り 0')
    await submit()

    expect(send).toHaveBeenCalledWith(text, expect.stringMatching(/^[0-9a-f]{32}$/))
    expect(value()).toBe('')
  })

  it('281文字は送れない', async () => {
    await open()

    await input().setValue('あ'.repeat(281))
    await submit()

    expect(body().get('[data-test="remaining"]').text()).toBe('残り -1')
    expect(button().attributes('disabled')).toBeDefined()
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    [
      new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      'コメントに失敗しました。時間をおいて再度お試しください',
    ],
    [new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'), 'この投稿は見つかりません'],
    [new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE), NETWORK_ERROR_MESSAGE],
  ])('失敗（%o）は文言を出して、書いた文を残す', async (error, message) => {
    send.mockRejectedValue(error)
    await open()

    await input().setValue('残す文')
    await submit()

    expect(body().get('[role="alert"]').text()).toContain(message)
    expect(value()).toBe('残す文')
  })

  it('入力の誤りは、欄の下に出す', async () => {
    send.mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '入力内容に誤りがあります', {
        content: '280文字以内で入力してください',
      }),
    )
    await open()

    await input().setValue('本文')
    await submit()

    expect(body().text()).toContain('280文字以内で入力してください')
    expect(value()).toBe('本文')
  })

  it('送っている間は、2回送らない', async () => {
    let resolve!: () => void
    send.mockReturnValue(new Promise<void>((done) => (resolve = done)))
    await open()

    await input().setValue('本文')
    await submit()
    await submit()
    resolve()
    await flushPromises()

    expect(send).toHaveBeenCalledTimes(1)
    expect(value()).toBe('')
  })
})
