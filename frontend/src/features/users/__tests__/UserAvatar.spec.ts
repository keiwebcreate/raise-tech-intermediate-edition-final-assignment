import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VIcon, VImg } from 'vuetify/components'

import { createAppVuetify } from '@/plugins/vuetify'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import UserAvatar from '../UserAvatar.vue'

const OLD = 'http://127.0.0.1:9091/icons/old.webp'
const NEW = 'http://127.0.0.1:9091/icons/new.webp'

function mountAvatar(iconUrl: string | null) {
  return mount(UserAvatar, {
    props: { iconUrl, size: 40 },
    global: { plugins: [createAppVuetify()] },
  })
}

describe('人の丸いアイコン', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => vi.unstubAllGlobals())

  it('画像があれば画像を出す。名前が横にあるので、読み上げの名前は付けない', () => {
    const wrapper = mountAvatar(OLD)

    expect(wrapper.getComponent(VImg).props()).toMatchObject({ src: OLD, alt: '' })
    expect(wrapper.findComponent(VIcon).exists()).toBe(false)
  })

  it('画像がなければ、初期のアイコン', () => {
    const wrapper = mountAvatar(null)

    expect(wrapper.findComponent(VImg).exists()).toBe(false)
    expect(wrapper.findComponent(VIcon).exists()).toBe(true)
  })

  it('画像が読めなければ、初期のアイコンに戻す', async () => {
    const wrapper = mountAvatar(OLD)

    wrapper.getComponent(VImg).vm.$emit('error', OLD)
    await flushPromises()

    expect(wrapper.findComponent(VImg).exists()).toBe(false)
    expect(wrapper.findComponent(VIcon).exists()).toBe(true)
  })

  // 期限付きの URL は1時間で切れる。読み直して新しい URL が来たら、もう一度画像を出す
  it('読めなかったあとに URL が変わったら、もう一度画像を試す', async () => {
    const wrapper = mountAvatar(OLD)
    wrapper.getComponent(VImg).vm.$emit('error', OLD)

    await wrapper.setProps({ iconUrl: NEW })

    expect(wrapper.getComponent(VImg).props('src')).toBe(NEW)
  })
})
