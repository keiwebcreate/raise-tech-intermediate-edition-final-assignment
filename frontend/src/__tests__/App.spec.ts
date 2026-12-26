import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import App from '@/App.vue'
import { useAuthStore } from '@/features/auth/authStore'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'
import { reloadPage } from '@/shared/reload'

vi.mock('@/shared/reload')

async function mountAt(path: string, status: 'checking' | 'ready' | 'failed') {
  const pinia = createPinia()
  useAuthStore(pinia).status = status
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  const wrapper = mount(App, { global: { plugins: [pinia, router, createAppVuetify()] } })
  await flushPromises()
  return { wrapper, router }
}

describe('App', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('ログインの状態を確かめているあいだは、読み込み中の表示だけ', async () => {
    const { wrapper } = await mountAt('/no-such-page', 'checking')

    expect(wrapper.find('[aria-label="読み込み中"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('ページが見つかりません')
  })

  it('確かめに失敗したら、文言と「もう一度読み込む」', async () => {
    const { wrapper } = await mountAt('/no-such-page', 'failed')

    expect(wrapper.text()).toContain('読み込みに失敗しました')
    expect(wrapper.text()).not.toContain('ページが見つかりません')

    const button = wrapper.get('button')
    expect(button.text()).toBe('もう一度読み込む')
    await button.trigger('click')
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('見つからない画面（S-19）：文言を出し、「ホームへ戻る」でホームへ移る', async () => {
    const { wrapper, router } = await mountAt('/no-such-page', 'ready')
    expect(wrapper.text()).toContain('ページが見つかりません')

    const link = wrapper.get('a')
    expect(link.text()).toBe('ホームへ戻る')
    expect(link.find('svg').exists()).toBe(true)
    await link.trigger('click')
    // ホームの画面は import() で遅れて読むので、移り終わるまで待つ
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })
})
