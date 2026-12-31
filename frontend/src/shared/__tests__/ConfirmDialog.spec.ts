import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VBtn } from 'vuetify/components'

import { createAppVuetify } from '@/plugins/vuetify'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { stubBrowserForVuetify } from './browserStubs'

const body = () => new DOMWrapper(document.body)

async function open(props: { loading?: boolean; confirmDelayMs?: number } = {}) {
  const wrapper = mount(ConfirmDialog, {
    props: {
      modelValue: true,
      message: '本棚から外しますか？ 星と感想も消えます',
      confirmLabel: '外す',
      danger: true,
      ...props,
    },
    global: { plugins: [createAppVuetify()] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

describe('確認ダイアログ（M-03）', () => {
  beforeEach(stubBrowserForVuetify)
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('文言と、「キャンセル」と実行のボタンを出す', async () => {
    await open()

    expect(body().get('[role="dialog"]').text()).toContain('本棚から外しますか？')
    expect(body().get('[data-test="cancel"]').text()).toBe('キャンセル')
    expect(body().get('[data-test="confirm"]').text()).toBe('外す')
  })

  it('実行のボタンで confirm、「キャンセル」で閉じる', async () => {
    const wrapper = await open()

    await body().get('[data-test="confirm"]').trigger('click')
    expect(wrapper.emitted('confirm')).toHaveLength(1)

    await body().get('[data-test="cancel"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
  })

  it('実行しているあいだは、どちらのボタンも押せない', async () => {
    await open({ loading: true })

    expect(body().get('[data-test="cancel"]').attributes('disabled')).toBeDefined()
    expect(body().get('[data-test="confirm"]').attributes('disabled')).toBeDefined()
  })

  describe('開いてすぐは実行を押せなくする（confirmDelayMs）', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    // 順番が大事：スパイを戻してから、本物のタイマーに戻す
    afterEach(() => {
      vi.restoreAllMocks()
      vi.useRealTimers()
    })

    const confirmButton = () => body().get('[data-test="confirm"]')
    const disabled = () => confirmButton().attributes('disabled') !== undefined
    // disabled を通さずに、押したときの処理だけを呼ぶ（画面と処理の二重の守りを別々に確かめる）
    const forcePress = async (wrapper: Awaited<ReturnType<typeof open>>) => {
      const button = wrapper
        .findAllComponents(VBtn)
        .find((item) => item.attributes('data-test') === 'confirm')!
      button.vm.$emit('click', new MouseEvent('click'))
      await flushPromises()
    }
    const advance = async (ms: number) => {
      vi.advanceTimersByTime(ms)
      await flushPromises()
    }

    it('開いた直後と 399ms までは押せず、400ms で押せる', async () => {
      const wrapper = await open({ confirmDelayMs: 400 })

      for (const wait of [0, 399]) {
        await advance(wait)
        expect(disabled()).toBe(true)
        await confirmButton().trigger('click')
        await forcePress(wrapper)
        expect(wrapper.emitted('confirm')).toBeUndefined()
      }

      await advance(1)
      expect(disabled()).toBe(false)
      await confirmButton().trigger('click')
      expect(wrapper.emitted('confirm')).toHaveLength(1)
    })

    it('待っている間も「キャンセル」は押せる', async () => {
      const wrapper = await open({ confirmDelayMs: 400 })

      await body().get('[data-test="cancel"]').trigger('click')

      expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    })

    it('閉じて開き直すと数え直し、前のタイマーで早く押せるようにならない', async () => {
      const wrapper = await open({ confirmDelayMs: 400 })
      await advance(300)
      await wrapper.setProps({ modelValue: false })
      await wrapper.setProps({ modelValue: true })
      await flushPromises()

      await advance(100) // はじめに開いてから 400ms
      expect(disabled()).toBe(true)
      await forcePress(wrapper)
      expect(wrapper.emitted('confirm')).toBeUndefined()

      await advance(299)
      expect(disabled()).toBe(true)
      await advance(1) // 開き直してから 400ms
      expect(disabled()).toBe(false)
    })

    it.each(['閉じる', '部品を破棄する'])('%sと、待ちのタイマーを止める', async (how) => {
      const wrapper = await open({ confirmDelayMs: 400 })
      const set = vi.spyOn(globalThis, 'setTimeout')
      const clear = vi.spyOn(globalThis, 'clearTimeout')
      await wrapper.setProps({ modelValue: false })
      await wrapper.setProps({ modelValue: true })
      const index = set.mock.calls.findIndex(([, ms]) => ms === 400)
      expect(index).toBeGreaterThanOrEqual(0)
      const timer = set.mock.results[index]!.value

      if (how === '閉じる') await wrapper.setProps({ modelValue: false })
      else wrapper.unmount()

      expect(clear).toHaveBeenCalledWith(timer)
    })

    it('指定がなければ、開いてすぐ押せる', async () => {
      const wrapper = await open()

      expect(disabled()).toBe(false)
      await confirmButton().trigger('click')
      expect(wrapper.emitted('confirm')).toHaveLength(1)
    })
  })
})
