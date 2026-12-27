import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { effectScope, type Component, type EffectScope } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import { onPostEvent, type PostEvent } from '@/features/posts/postEvents'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'
import { me } from '../../../shared/__tests__/mountScreen'

// ログインした状態で、部品を1つ出す（画面全体ではなく、部品のテスト用）
export async function mountPart(component: Component, props: Record<string, unknown> = {}) {
  const pinia = createPinia()
  useAuthStore(pinia).user = me
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push('/search')
  const wrapper = mount(component, {
    props,
    global: { plugins: [pinia, router, createAppVuetify()] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router, pinia }
}

// 知らせ（postEvents）を集める。返した scope は、テストの後で stop する
export function collectPostEvents(): { events: PostEvent[]; scope: EffectScope } {
  const events: PostEvent[] = []
  const scope = effectScope()
  scope.run(() => onPostEvent((event) => events.push(event)))
  return { events, scope }
}
