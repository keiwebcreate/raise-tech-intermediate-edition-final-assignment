import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAppVuetify } from '@/plugins/vuetify'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'

// jsdom にないので、「画面に入った」を手で起こせる代わりを置く
let intersect: () => void = () => {}
let observed = 0

class FakeObserver {
  private callback: IntersectionObserverCallback
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
  }
  observe() {
    observed += 1
    intersect = () =>
      this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as never)
  }
  disconnect() {
    intersect = () => {}
  }
}

const mountScroll = (props: { hasMore: boolean; loading: boolean; failed: boolean }) =>
  mount(InfiniteScroll, { props, global: { plugins: [createAppVuetify()] } })

describe('InfiniteScroll', () => {
  enableAutoUnmount(afterEach)
  beforeEach(() => {
    observed = 0
    intersect = () => {}
    vi.stubGlobal('IntersectionObserver', FakeObserver)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('続きがあれば、下の端が見えたときに load', async () => {
    const wrapper = mountScroll({ hasMore: true, loading: false, failed: false })
    await flushPromises()

    intersect()

    expect(wrapper.emitted('load')).toHaveLength(1)
  })

  it('読み終わったら、もう一度見張る（下の端が見えたままでも続きが読める）', async () => {
    const wrapper = mountScroll({ hasMore: true, loading: false, failed: false })
    await flushPromises()

    await wrapper.setProps({ loading: true })
    await wrapper.setProps({ loading: false })
    await flushPromises()

    expect(observed).toBe(2)
  })

  it('失敗したら、勝手に読まず「もう一度読み込む」を出す', async () => {
    const wrapper = mountScroll({ hasMore: true, loading: false, failed: true })
    await flushPromises()

    intersect()
    expect(wrapper.emitted('load')).toBeUndefined()
    expect(wrapper.text()).toContain('読み込みに失敗しました')

    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('load')).toHaveLength(1)
  })

  it('続きがなければ、何も出さない', async () => {
    const wrapper = mountScroll({ hasMore: false, loading: false, failed: false })
    await flushPromises()

    intersect()

    expect(wrapper.emitted('load')).toBeUndefined()
    expect(wrapper.text()).toBe('')
  })
})
