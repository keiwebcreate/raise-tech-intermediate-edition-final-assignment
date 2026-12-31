import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useUnloadGuard } from '../useUnloadGuard'

describe('書きかけのタブを閉じるとき', () => {
  enableAutoUnmount(afterEach)
  it('必要なときだけ preventDefault し、外したあとは聞かない', () => {
    let dirty = false
    const wrapper = mount(
      defineComponent(() => {
        useUnloadGuard(() => dirty)
        return () => h('p', '書きかけ')
      }),
    )
    const dispatch = () => {
      const event = new Event('beforeunload', { cancelable: true })
      const prevent = vi.spyOn(event, 'preventDefault')
      window.dispatchEvent(event)
      return { event, prevent }
    }
    expect(dispatch().prevent).not.toHaveBeenCalled()
    dirty = true
    const asked = dispatch()
    expect(asked.prevent).toHaveBeenCalledTimes(1)
    expect(asked.event.defaultPrevented).toBe(true)
    dirty = false
    expect(dispatch().prevent).not.toHaveBeenCalled()
    dirty = true
    wrapper.unmount()
    expect(dispatch().prevent).not.toHaveBeenCalled()
  })
})
