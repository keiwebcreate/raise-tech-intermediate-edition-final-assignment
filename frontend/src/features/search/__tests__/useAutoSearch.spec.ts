import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView, useRoute } from 'vue-router'

import { nextMillisecond } from '../../../shared/__tests__/mountScreen'
import { useAutoSearch } from '../useAutoSearch'
import { normalizeHashtagQuery } from '@/features/hashtags/hashtagText'

// 受け取る関数は、テストごとに空にする
const onSearch = vi.fn<(text: string) => void>()
const load = vi.fn<() => void>()
const reset = vi.fn<() => void>()

// 画面の代わり。URL の q を言葉にして、素の input を1つ出す
type TextOptions = Pick<Parameters<typeof useAutoSearch>[0], 'normalize'> & {
  measure?: (text: string) => string
}

const userSearch: TextOptions = {
  normalize: (text) => text.trim(),
  measure: (text) =>
    text
      .trim()
      .replace(/^[@＠]/, '')
      .trim(),
}

const page = (textOptions: TextOptions) =>
  defineComponent(() => {
    const route = useRoute()
    const { words, tooLong, onInput, onSubmit, onKeydown } = useAutoSearch({
      query: () =>
        route.name === 'search' && route.query.tab !== 'other'
          ? typeof route.query.q === 'string'
            ? route.query.q
            : ''
          : null,
      ...textOptions,
      maxLength: 5,
      onSearch,
      load,
      reset,
    })
    return () =>
      h(
        'form',
        {
          onInput,
          onCompositionend: onInput,
          onKeydown,
          onSubmit: (event: Event) => {
            event.preventDefault()
            onSubmit()
          },
        },
        [
          h('input', {
            value: words.value,
            onInput: (event: Event) => (words.value = (event.target as HTMLInputElement).value),
          }),
          tooLong.value ? h('p', '長すぎる') : null,
        ],
      )
  })

async function open(
  path = '/search',
  textOptions: TextOptions = { normalize: (text) => text.trim().replace(/^@/, '') },
) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/search', name: 'search', component: page(textOptions) },
      { path: '/other', name: 'other', component: { render: () => null } },
    ],
  })
  await router.push(path)
  const wrapper = mount(
    defineComponent(() => () => h(RouterView)),
    { global: { plugins: [router] } },
  )
  await flushPromises()
  nextMillisecond()
  const input = () => wrapper.get<HTMLInputElement>('input')
  // 打つ。composing は日本語の変換中
  async function type(value: string, composing = false) {
    input().element.value = value
    input().element.dispatchEvent(
      new InputEvent('input', { bubbles: true, isComposing: composing }),
    )
    await flushPromises()
  }
  return { wrapper, router, input, type }
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('useAutoSearch（打つたびに探す）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => vi.useRealTimers())
  enableAutoUnmount(afterEach)

  describe('B-07：送る語と長さ・空の判定に使う語を分ける', () => {
    it('measure 未指定：URL の # は検索せず、そのまま欄に復元する', async () => {
      const { input } = await open('/search?q=%23', { normalize: normalizeHashtagQuery })

      expect(input().element.value).toBe('#')
      expect(reset).toHaveBeenCalledTimes(1)
      expect(load).not.toHaveBeenCalled()
      expect(onSearch).not.toHaveBeenCalled()
    })

    it.each(['入力停止', 'Enter'])('空の URL で @ だけ入力しても%sで新たに探さない', async (by) => {
      const { type, wrapper } = await open('/search', userSearch)
      expect(reset).toHaveBeenCalledTimes(1)
      await type('@')

      if (by === 'Enter') await wrapper.get('form').trigger('submit')
      await wait(300)

      expect(onSearch).not.toHaveBeenCalled()
      expect(load).not.toHaveBeenCalled()
      expect(reset).toHaveBeenCalledTimes(1)
    })

    it.each(['入力停止', 'Enter'])(
      '結果がある欄を @ にすると%sで URL を空にしてから結果を片づける',
      async (by) => {
        const { type, wrapper, router } = await open('/search?q=taro', userSearch)
        expect(load).toHaveBeenCalledTimes(1)
        expect(reset).not.toHaveBeenCalled()
        await type('@')

        if (by === 'Enter') await wrapper.get('form').trigger('submit')
        await wait(300)
        expect(onSearch).toHaveBeenCalledExactlyOnceWith('')
        expect(reset).not.toHaveBeenCalled()

        await router.replace('/search')
        await flushPromises()

        expect(router.currentRoute.value.fullPath).toBe('/search')
        expect(reset).toHaveBeenCalledTimes(1)
        expect(load).toHaveBeenCalledTimes(1)
      },
    )

    it('上限5文字でも先頭の @ だけを長さから外し、@@taro をそのまま送る', async () => {
      const { type } = await open('/search', userSearch)

      await type('@@taro')
      await wait(300)

      expect(onSearch).toHaveBeenCalledExactlyOnceWith('@@taro')
    })

    it('同じ URL の語では入力停止で再送せず、Enter で一覧だけを読み直す', async () => {
      const { type, wrapper } = await open('/search?q=@taro', userSearch)
      expect(load).toHaveBeenCalledTimes(1)
      await type(' @taro ')
      await wait(300)
      expect(onSearch).not.toHaveBeenCalled()
      expect(load).toHaveBeenCalledTimes(1)

      await wrapper.get('form').trigger('submit')

      expect(load).toHaveBeenCalledTimes(2)
      expect(onSearch).not.toHaveBeenCalled()
    })

    it('離脱中に query が null になると欄も結果も更新しない', async () => {
      const { input, router } = await open('/search?q=taro', userSearch)
      expect(load).toHaveBeenCalledTimes(1)

      // 同じ部品を残して query の変化だけを観測する。
      await router.push('/search?tab=other&q=hana')
      await flushPromises()

      expect(input().element.value).toBe('taro')
      expect(load).toHaveBeenCalledTimes(1)
      expect(reset).not.toHaveBeenCalled()
      expect(onSearch).not.toHaveBeenCalled()
    })
  })

  it('入力が止まって0.3秒で、そろえた言葉で1回だけ探す', async () => {
    const { type } = await open()

    await type('a')
    await wait(200)
    await type(' @ab ')
    await wait(299)
    expect(onSearch).not.toHaveBeenCalled()
    await wait(1)

    expect(onSearch).toHaveBeenCalledTimes(1)
    expect(onSearch).toHaveBeenCalledWith('ab')
  })

  it('変換中は探さず、前に待っていた分も止める', async () => {
    const { type } = await open()

    await type('a')
    await type('aや', true)
    await wait(1000)

    expect(onSearch).not.toHaveBeenCalled()
  })

  it('変換を決めたら、0.3秒後に探す', async () => {
    const { type, input } = await open()
    await type('山', true)

    await input().trigger('compositionend')
    await wait(300)

    expect(onSearch).toHaveBeenCalledWith('山')
  })

  it('Enter はすぐ探し、待っていた分は流さない', async () => {
    const { wrapper, type } = await open()
    await type('ab')

    await wrapper.get('form').trigger('submit')
    await wait(1000)

    expect(onSearch).toHaveBeenCalledTimes(1)
    expect(load).not.toHaveBeenCalled()
  })

  it.each([
    ['1回目の Enter は送る', {}, false],
    ['変換を決める Enter は送らない', { isComposing: true }, true],
    ['押しっぱなしの2回目からの Enter は送らない', { repeat: true }, true],
  ])('%s', async (_name, state, prevented) => {
    const { input } = await open()
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      ...state,
    })

    input().element.dispatchEvent(event)

    // 止めると、ブラウザがフォームを送らない
    expect(event.defaultPrevented).toBe(prevented)
  })

  it('URL と同じ言葉の Enter は読み直す', async () => {
    const { wrapper } = await open('/search?q=ab')
    load.mockClear()

    await wrapper.get('form').trigger('submit')

    expect(load).toHaveBeenCalledTimes(1)
    expect(onSearch).not.toHaveBeenCalled()
  })

  it('時間が来ても、URL と同じ言葉なら何もしない', async () => {
    const { type } = await open('/search?q=ab')
    load.mockClear()

    await type('ab ')
    await wait(300)

    expect(onSearch).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
  })

  it('URL の言葉で開くと、欄に入れて読む。空なら片づける', async () => {
    const { router, input } = await open('/search?q=ab')
    expect(input().element.value).toBe('ab')
    expect(load).toHaveBeenCalledTimes(1)

    await router.replace('/search')
    await flushPromises()

    expect(input().element.value).toBe('')
    expect(reset).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('欄の文字をそろえたものが URL と同じなら、欄を書き換えない（打った空白を残す）', async () => {
    const { router, input, type } = await open()
    await type('@ab ')

    await router.replace('/search?q=ab')
    await flushPromises()

    expect(input().element.value).toBe('@ab ')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('長すぎる言葉は、探しも読みもしない', async () => {
    const { wrapper, type } = await open()

    await type('abcdef')
    await wait(300)
    await wrapper.get('form').trigger('submit')

    expect(wrapper.text()).toContain('長すぎる')
    expect(onSearch).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
  })

  it('長すぎる言葉の URL で開いても読まない', async () => {
    await open('/search?q=abcdef')

    expect(load).not.toHaveBeenCalled()
  })

  it('絵文字は1文字と数える', async () => {
    const { type } = await open()

    await type('😀😀😀😀😀')
    await wait(300)

    expect(onSearch).toHaveBeenCalledWith('😀😀😀😀😀')
  })

  it('ほかの画面へ移ったら、待っていた分は流さない', async () => {
    const { router, type } = await open()
    await type('ab')

    await router.push('/other')
    await wait(1000)

    expect(onSearch).not.toHaveBeenCalled()
  })

  it('部品が消えたら、待っていた分は流さない', async () => {
    const { wrapper, type } = await open()
    await type('ab')

    wrapper.unmount()
    await wait(1000)

    expect(onSearch).not.toHaveBeenCalled()
  })
})
