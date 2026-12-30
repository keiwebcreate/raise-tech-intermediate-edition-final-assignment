import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import type { Component } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'

// ログイン・新規登録の画面を、指定の URL で開く（ガードは入れない）
export async function mountPage(
  page: Component,
  path: string,
  expired = false,
  withdrawn = false, // 退会して来たとき
) {
  const pinia = createPinia()
  if (expired) useAuthStore(pinia).expire()
  if (withdrawn) useAuthStore(pinia).withdrawn = true
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  const wrapper = mount(page, {
    global: { plugins: [pinia, router, createAppVuetify()] },
    attachTo: document.body,
  })
  await flushPromises()

  const input = (name: string) => wrapper.get<HTMLInputElement>(`input[name="${name}"]`)
  const fill = async (values: Record<string, string>) => {
    for (const [name, value] of Object.entries(values)) await input(name).setValue(value)
  }
  const submit = async () => {
    await wrapper.get('form').trigger('submit')
    await flushPromises()
  }
  return { wrapper, router, input, fill, submit }
}
