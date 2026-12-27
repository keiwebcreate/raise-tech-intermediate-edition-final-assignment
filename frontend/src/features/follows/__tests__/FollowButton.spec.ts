import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import type { UserListItem } from '@/features/users/usersApi'
import { createAppVuetify } from '@/plugins/vuetify'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import * as followApi from '../followApi'
import FollowButton from '../FollowButton.vue'
import { user } from './fixtures'

vi.mock('../followApi')

function mountButtons(...users: UserListItem[]) {
  return mount(
    defineComponent(
      () => () =>
        h(
          'div',
          users.map((item) => h(FollowButton, { user: item })),
        ),
    ),
    { global: { plugins: [createPinia(), createAppVuetify()] }, attachTo: document.body },
  )
}

describe('FollowButton（profile.md 4.3）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
    vi.mocked(followApi.unfollowUser).mockResolvedValue({ following: false, followerCount: 0 })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it.each([
    ['フォローしていない', {}, 'フォローする'],
    ['相手だけがフォローしている', { followedBy: true }, 'フォローバック'],
    ['フォロー中', { following: true }, 'フォロー中'],
    ['互いにフォロー', { following: true, followedBy: true }, 'フォロー中'],
  ])('%s：「%s」', (_name, values, label) => {
    const wrapper = mountButtons(user(values))

    expect(wrapper.get('[data-test="follow-label"]').text()).toBe(label)
    expect(wrapper.get('button').attributes('aria-label')).toBe(`${label}（@hanako）`)
  })

  it('自分には何も出さない', () => {
    const wrapper = mountButtons(user({ isMe: true }))

    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('フォローは確認なし。同じ人のボタンは全部そろう', async () => {
    const wrapper = mountButtons(user(), user())

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(followApi.followUser).toHaveBeenCalledWith('hanako')
    expect(wrapper.findAll('[data-test="follow-label"]').map((found) => found.text())).toEqual([
      'フォロー中',
      'フォロー中',
    ])
  })

  it('解除は、確かめてから。「キャンセル」では何もしない', async () => {
    const wrapper = mountButtons(user({ following: true }))

    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(body().text()).toContain('@hanako さんのフォローを解除しますか？')
    expect(followApi.unfollowUser).not.toHaveBeenCalled()

    await click('[data-test="cancel"]')
    expect(followApi.unfollowUser).not.toHaveBeenCalled()
    expect(wrapper.get('[data-test="follow-label"]').text()).toBe('フォロー中')
  })

  it('「解除する」で解除する', async () => {
    const wrapper = mountButtons(user({ following: true }))

    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(body().get('[data-test="confirm"]').text()).toBe('解除する')
    await click('[data-test="confirm"]')

    expect(followApi.unfollowUser).toHaveBeenCalledWith('hanako')
    expect(wrapper.get('[data-test="follow-label"]').text()).toBe('フォローする')
  })
})
