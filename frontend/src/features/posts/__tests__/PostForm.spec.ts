import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import type { EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import PostForm from '@/features/posts/PostForm.vue'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { post } from './fixtures'
import { collectPostEvents, mountPart } from './mountPosts'

vi.mock('@/features/posts/postsApi')

const POST_FAILED = '投稿に失敗しました。時間をおいて再度お試しください'

describe('PostForm（投稿の入力欄）', () => {
  let scope: EffectScope | undefined

  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
  })
  afterEach(() => {
    scope?.stop()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function setup(props: Record<string, unknown> = {}) {
    const mounted = await mountPart(PostForm, props)
    const textarea = mounted.wrapper.get('textarea[name="content"]')
    const button = mounted.wrapper.get('button[type="submit"]')
    const submit = async () => {
      await mounted.wrapper.get('form').trigger('submit')
      await flushPromises()
    }
    const remaining = () => mounted.wrapper.get('[data-test="remaining"]')
    return { ...mounted, textarea, button, submit, remaining }
  }

  it('はじめは残り280で、押せない', async () => {
    const { button, remaining } = await setup()

    expect(remaining().text()).toBe('残り 280')
    expect(button.text()).toBe('投稿する')
    expect(button.attributes('disabled')).toBeDefined()
  })

  it.each([
    // 前後の空白と改行を取ってから数える（サーバーと同じ）
    ['280文字＋末尾の改行は送れる', 'あ'.repeat(280) + '\n', '残り 0', false],
    ['全角の空白だけは押せない', '　　', '残り 280', true],
    ['281文字は赤で押せない', 'あ'.repeat(281), '残り -1', true],
    ['絵文字は1文字と数える', '📚'.repeat(280), '残り 0', false],
  ])('%s', async (_name, text, count, disabled) => {
    const { textarea, button, remaining } = await setup()

    await textarea.setValue(text)

    expect(remaining().text()).toBe(count)
    expect(button.attributes('disabled') !== undefined).toBe(disabled)
  })

  it('残り20文字から黄色、超えたら赤', async () => {
    const { textarea, remaining } = await setup()

    await textarea.setValue('a'.repeat(259))
    expect(remaining().classes()).not.toContain('warning')
    await textarea.setValue('a'.repeat(260))
    expect(remaining().classes()).toContain('warning')
    await textarea.setValue('a'.repeat(281))
    expect(remaining().classes()).toContain('over')
  })

  it('投稿すると、知らせて「投稿しました」と出し、欄を空にする', async () => {
    const created = post({ id: 9, content: '本文' })
    vi.mocked(postsApi.createPost).mockResolvedValue(created)
    const collected = collectPostEvents()
    scope = collected.scope
    const { wrapper, pinia, textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()

    expect(postsApi.createPost).toHaveBeenCalledWith('本文')
    expect(collected.events).toEqual([{ type: 'created', post: created }])
    expect(useSnackbarStore(pinia).message).toBe('投稿しました')
    expect((textarea.element as HTMLTextAreaElement).value).toBe('')
    expect(wrapper.emitted('done')).toHaveLength(1)
  })

  it('送っているあいだは、2回送らない', async () => {
    vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
    const { textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()
    await submit()

    expect(postsApi.createPost).toHaveBeenCalledTimes(1)
  })

  // 投稿できると欄を空にするので、送っている間に打ち足した文字が消えないようにする
  it('送っているあいだは、本文を書き換えられない', async () => {
    vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
    const { textarea, submit } = await setup()
    await textarea.setValue('本文')
    expect(textarea.attributes('readonly')).toBeUndefined()

    await submit()

    expect(textarea.attributes('readonly')).toBeDefined()
  })

  it('空のときは、フォームを送っても何もしない', async () => {
    const { submit } = await setup()

    await submit()

    expect(postsApi.createPost).not.toHaveBeenCalled()
  })

  it.each([
    ['サーバーの失敗', new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE), POST_FAILED],
    [
      '通信の失敗',
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      NETWORK_ERROR_MESSAGE,
    ],
  ])('%sでは、文言を出して本文を消さない', async (_name, error, text) => {
    vi.mocked(postsApi.createPost).mockRejectedValue(error)
    const { wrapper, textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()

    expect(wrapper.text()).toContain(text)
    expect((textarea.element as HTMLTextAreaElement).value).toBe('本文')
    expect(wrapper.emitted('done')).toBeUndefined()
  })

  it('サーバーの入力の誤りは、欄の下に出す', async () => {
    vi.mocked(postsApi.createPost).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', {
        content: '280文字以内で入力してください',
      }),
    )
    const { wrapper, textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()

    expect(wrapper.text()).toContain('280文字以内で入力してください')
  })

  describe('編集', () => {
    it('今の本文が入り、直していなくても「保存する」を押せる', async () => {
      const { textarea, button } = await setup({ post: post({ content: 'もとの本文' }) })

      expect((textarea.element as HTMLTextAreaElement).value).toBe('もとの本文')
      expect(button.text()).toBe('保存する')
      expect(button.attributes('disabled')).toBeUndefined()
    })

    it('保存すると、知らせて「投稿を更新しました」と出す', async () => {
      const saved = post({ content: '直した本文', editedAt: '2026-12-27T03:00:00.000000Z' })
      vi.mocked(postsApi.updatePost).mockResolvedValue(saved)
      const collected = collectPostEvents()
      scope = collected.scope
      const { wrapper, pinia, textarea, submit } = await setup({ post: post() })

      await textarea.setValue('直した本文')
      await submit()

      expect(postsApi.updatePost).toHaveBeenCalledWith(1, '直した本文')
      expect(collected.events).toEqual([{ type: 'updated', post: saved }])
      expect(useSnackbarStore(pinia).message).toBe('投稿を更新しました')
      expect(wrapper.emitted('done')).toHaveLength(1)
    })

    it('サーバーの失敗は「保存に失敗しました」', async () => {
      vi.mocked(postsApi.updatePost).mockRejectedValue(
        new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper, submit } = await setup({ post: post() })

      await submit()

      expect(wrapper.text()).toContain(SAVE_FAILED_MESSAGE)
    })
  })
})
