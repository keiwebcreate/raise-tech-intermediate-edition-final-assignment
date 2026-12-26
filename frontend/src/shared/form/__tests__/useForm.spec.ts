import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'

const SAVE_FAILED = '保存に失敗しました。時間をおいて再度お試しください'

// useForm は画面の中で使うので、入力欄が2つあるだけの部品を作って確かめる
function mountForm(options?: Parameters<typeof useForm>[0]) {
  let api!: ReturnType<typeof useForm>
  const Form = defineComponent({
    setup() {
      api = useForm(options)
      return () =>
        h('form', { ref: 'form' }, [
          h('input', { name: 'title' }),
          h('textarea', { name: 'review' }),
        ])
    },
  })
  const wrapper = mount(Form, { attachTo: document.body })
  return { wrapper, api }
}

const failWith = (error: ApiError) => () => Promise.reject(error)

describe('useForm', () => {
  enableAutoUnmount(afterEach)

  it.each([
    ['title', 'input'],
    ['review', 'textarea'],
  ])('%s の誤りがあれば、送らずにその欄（%s）へ移る', async (field, tag) => {
    const { wrapper, api } = mountForm()
    const send = vi.fn<() => Promise<void>>()

    await api.submit({ [field]: '誤りです' }, send)
    await flushPromises()

    expect(send).not.toHaveBeenCalled()
    expect(api.errors.value).toEqual({ [field]: '誤りです' })
    expect(document.activeElement).toBe(wrapper.get(tag).element)
  })

  it('サーバーの項目の誤りは欄に、そうでない失敗は message に入れる', async () => {
    const { api } = mountForm()

    await api.submit(
      {},
      failWith(
        new ApiError(422, 'VALIDATION_ERROR', '確認してください', { status: '選んでください' }),
      ),
    )

    // 欄がない名前（状態の選択など）でも、落ちない
    expect(api.errors.value).toEqual({ status: '選んでください' })
    expect(api.message.value).toBe('')

    await api.submit({}, failWith(new ApiError(404, 'BOOK_NOT_FOUND', 'この本は見つかりません')))

    expect(api.message.value).toBe('この本は見つかりません')
  })

  it.each([
    [500, SAVE_FAILED],
    [null, NETWORK_ERROR_MESSAGE],
  ])('status %s の失敗の文言は「%s」', async (status, expected) => {
    const { api } = mountForm({ serverErrorMessage: SAVE_FAILED })

    await api.submit({}, failWith(new ApiError(status, 'X', NETWORK_ERROR_MESSAGE)))

    expect(api.message.value).toBe(expected)
  })

  it('送っているあいだは、2回送らない', async () => {
    const { api } = mountForm()
    let finish = () => {}
    const send = vi.fn<() => Promise<void>>(
      () => new Promise<void>((resolve) => (finish = resolve)),
    )

    const first = api.submit({}, send)
    await api.submit({}, send)
    expect(api.submitting.value).toBe(true)
    finish()
    await first

    expect(send).toHaveBeenCalledTimes(1)
    expect(api.submitting.value).toBe(false)
  })

  it.each([
    [true, true],
    [false, false],
  ])('変換中=%s の Enter は止める=%s', (isComposing, prevented) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', isComposing, cancelable: true })

    ignoreComposingEnter(event)

    expect(event.defaultPrevented).toBe(prevented)
  })
})
