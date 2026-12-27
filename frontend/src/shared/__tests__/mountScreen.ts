import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'

export const me = {
  id: 1,
  email: 'a@example.com',
  username: 'taro',
  displayName: 'たろう',
  iconUrl: null,
}

// モーダルは body の下に出るので、body の中を探す
export const body = () => new DOMWrapper(document.body)

// 時計が1ミリ秒進むまで待つ。Vue は、付けたのと同じミリ秒に起きたイベントを、親の要素の処理に渡さないため、
// 画面を出した直後に欄へ打つテストは、これを挟まないと、ときどき打ったことに気づかれない
export function nextMillisecond() {
  const start = Date.now()
  while (Date.now() <= start);
}

export async function click(selector: string) {
  await body().get(selector).trigger('click')
  await flushPromises()
}

// ログインした状態で、指定の URL の画面を開く（ルートの部品を RouterView で出す）
export async function mountScreen(path: string) {
  const pinia = createPinia()
  useAuthStore(pinia).user = me
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  const wrapper = mount(
    defineComponent(() => () => h(RouterView)),
    { global: { plugins: [pinia, router, createAppVuetify()] }, attachTo: document.body },
  )
  await flushPromises()
  return { wrapper, router, pinia }
}
