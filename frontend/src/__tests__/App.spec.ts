import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import App from '@/App.vue'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'

describe('見つからない画面（S-19）', () => {
  it('ない URL で文言を出し、「ホームへ戻る」でホームへ移る', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/no-such-page')
    const wrapper = mount(App, { global: { plugins: [createPinia(), router, createAppVuetify()] } })
    await flushPromises()
    expect(wrapper.text()).toContain('ページが見つかりません')

    const link = wrapper.get('a')
    expect(link.text()).toBe('ホームへ戻る')
    expect(link.find('svg').exists()).toBe(true)
    await link.trigger('click')
    // ホームの画面は import() で遅れて読むので、移り終わるまで待つ
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })
})
