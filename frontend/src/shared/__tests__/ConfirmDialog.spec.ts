import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createAppVuetify } from '@/plugins/vuetify'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { stubBrowserForVuetify } from './browserStubs'

const body = () => new DOMWrapper(document.body)

async function open(props: { loading?: boolean } = {}) {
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
})
