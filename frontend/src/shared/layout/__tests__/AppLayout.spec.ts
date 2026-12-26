import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { VApp } from 'vuetify/components'

import * as authApi from '@/features/auth/authApi'
import { useAuthStore } from '@/features/auth/authStore'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'
import { ApiError } from '@/shared/api/errors'
import AppLayout from '@/shared/layout/AppLayout.vue'

vi.mock('@/features/auth/authApi')

const me = {
  id: 1,
  email: 'a@example.com',
  username: 'taro',
  displayName: 'たろう',
  iconUrl: null,
}

// メニューや引き出しは body の下に出るので、body の中を探す
const body = () => new DOMWrapper(document.body)

async function mountAt(width: number) {
  vi.stubGlobal('innerWidth', width) // Vuetify は、作るときに画面の幅を読む
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.user = me
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/')
  // 引き出しは、v-app の中でないと動かない
  const inApp = defineComponent(
    () => () => h(VApp, () => h(AppLayout, null, { default: () => h('p', '中身') })),
  )
  const wrapper = mount(inApp, {
    global: { plugins: [pinia, router, createAppVuetify()] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router, auth }
}

async function click(selector: string) {
  await body().get(selector).trigger('click')
  await flushPromises()
}

describe('AppLayout', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    // jsdom にないので、部品が使う分だけ用意する
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.stubGlobal(
      'visualViewport',
      Object.assign(new EventTarget(), { width: 1280, height: 800, offsetLeft: 0, offsetTop: 0 }),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  // 後に登録した方が先に動くので、部品を外してから、上の後片付けをする
  enableAutoUnmount(afterEach)

  it('画面の名前を見出しに出し、中身を表示する', async () => {
    const { wrapper } = await mountAt(1280)

    expect(wrapper.get('h1').text()).toBe('ホーム')
    expect(wrapper.text()).toContain('中身')
  })

  it('パソコンの幅：左のメニューに、できた項目だけを文字で出す', async () => {
    const { wrapper } = await mountAt(1280)

    const links = wrapper.get('nav[aria-label="メニュー"]').findAll('a')
    expect(links.map((link) => link.text())).toEqual(['ホーム'])
    expect(links[0]?.attributes('aria-current')).toBe('page')
    expect(wrapper.find('[data-test="side-menu"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('たろう')
    expect(wrapper.find('button[aria-label="メニューを開く"]').exists()).toBe(false)
  })

  it('タブレットの幅：アイコンだけのメニュー（読み上げる名前は付ける）', async () => {
    const { wrapper } = await mountAt(900)

    const link = wrapper.get('[data-test="side-menu"] a')
    expect(link.text()).toBe('')
    expect(link.attributes('aria-label')).toBe('ホーム')
    expect(wrapper.get('[data-test="side-menu"]').text()).not.toContain('たろう')
  })

  it('スマホの幅：下にメニュー、左上の自分のアイコンで引き出し', async () => {
    const { wrapper } = await mountAt(375)

    expect(wrapper.find('[data-test="side-menu"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="bottom-menu"] a').attributes('aria-label')).toBe('ホーム')

    await click('button[aria-label="メニューを開く"]')

    expect(document.body.textContent).toContain('たろう')
    expect(document.body.textContent).toContain('@taro')
    expect(document.body.textContent).toContain('ログアウト')
  })

  it.each([
    [1280, 'button[aria-label*="アカウントのメニュー"]'],
    [900, 'button[aria-label*="アカウントのメニュー"]'],
    [375, 'button[aria-label="メニューを開く"]'],
  ])('幅 %i：確認なしでログアウトして、ログイン画面へ', async (width, opener) => {
    const { router, auth } = await mountAt(width)

    await click(opener)
    await click('[data-test="logout"]')

    expect(authApi.logout).toHaveBeenCalledTimes(1)
    expect(auth.user).toBeNull()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/login'))
  })

  it('ログアウトに失敗したら、文言を出して、ログイン中のまま', async () => {
    vi.mocked(authApi.logout).mockRejectedValue(
      new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました。時間をおいて再度お試しください'),
    )
    const { router, auth } = await mountAt(1280)

    await click('button[aria-label*="アカウントのメニュー"]')
    await click('[data-test="logout"]')

    expect(document.body.textContent).toContain(
      '通信に失敗しました。時間をおいて再度お試しください',
    )
    expect(auth.user).toEqual(me)
    expect(router.currentRoute.value.fullPath).toBe('/')
  })
})
