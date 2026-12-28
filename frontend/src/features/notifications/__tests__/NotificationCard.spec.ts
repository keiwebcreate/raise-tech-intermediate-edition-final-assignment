import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { createAppVuetify } from '@/plugins/vuetify'
import { formatExact } from '@/shared/date'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import NotificationCard from '../NotificationCard.vue'
import type { NotificationItem } from '../notificationsApi'
import { notification } from './fixtures'

async function mountCard(item: NotificationItem = notification(), unread = false) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
  })
  await router.push('/')
  const wrapper = mount(NotificationCard, {
    props: { item, unread },
    global: { plugins: [router, createAppVuetify()] },
  })
  return { wrapper, router }
}

describe('NotificationCard', () => {
  beforeEach(() => {
    stubBrowserForVuetify()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-28T02:03:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  enableAutoUnmount(afterEach)

  it('文にリンクを1つだけ出し、押すと投稿へ移る', async () => {
    const { wrapper, router } = await mountCard()
    const link = wrapper.get('[data-test="notification-link"]')
    expect(link.text()).toBe('はなこさんがあなたの投稿にいいねしました')
    expect(link.attributes('href')).toBe('/posts/7')
    expect(wrapper.findAll('a')).toHaveLength(1)
    await link.trigger('click', { button: 0 })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/posts/7')
  })

  it('日時を押しても投稿へ1回だけ移る', async () => {
    const { wrapper, router } = await mountCard()
    const push = vi.spyOn(router, 'push')
    await wrapper.get('time').trigger('click', { button: 0 })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/posts/7')
    expect(push).toHaveBeenCalledExactlyOnceWith('/posts/7')
  })

  it('文のリンクを押してもカードの処理で二重に移らない', async () => {
    const { wrapper, router } = await mountCard()
    const push = vi.spyOn(router, 'push')
    await wrapper.get('[data-test="notification-link"]').trigger('click', { button: 0 })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/posts/7')
    expect(push).toHaveBeenCalledExactlyOnceWith('/posts/7')
  })

  it.each(
    [
      notification({ type: 'event_canceled', postId: null }),
      notification({ type: 'event_application_revoked' }),
      notification({ type: 'group_deleted' }),
    ].flatMap((item) => ['article', 'time', '.text'].map((target) => ({ item, target }))),
  )('$item.type の $target を押しても移らない', async ({ item, target }) => {
    const { wrapper, router } = await mountCard(item)
    const push = vi.spyOn(router, 'push')
    await wrapper.get(target).trigger('click', { button: 0 })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
    expect(push).not.toHaveBeenCalled()
  })

  it('通知の文字を選んでいる間は、カードを押しても移らない', async () => {
    const { wrapper, router } = await mountCard(notification({ excerpt: 'コピーする書き出し' }))
    document.body.append(wrapper.element)
    const selection = window.getSelection()!
    const range = document.createRange()
    range.selectNodeContents(wrapper.get('.excerpt').element)
    selection.removeAllRanges()
    selection.addRange(range)
    const push = vi.spyOn(router, 'push')
    try {
      expect(selection.toString()).toBe('コピーする書き出し')
      await wrapper.get('article').trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.path).toBe('/')
      expect(push).not.toHaveBeenCalled()
    } finally {
      selection.removeAllRanges()
      wrapper.element.remove()
    }
  })

  it.each([
    notification({ type: 'event_canceled', postId: null }),
    notification({ type: 'event_application_revoked' }),
    notification({ type: 'group_deleted' }),
  ])('$type の押せない通知にはリンクもボタンもない', async (item) => {
    const { wrapper, router } = await mountCard(item)
    expect(wrapper.find('a, button, [role="link"], [tabindex="0"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('読書会')
    await wrapper.trigger('click')
    expect(router.currentRoute.value.path).toBe('/')
  })

  it.each([false, true])('unread=%s の点と読み上げだけの「未読」', async (unread) => {
    const { wrapper } = await mountCard(notification(), unread)
    expect(wrapper.find('[data-test="unread-mark"]').exists()).toBe(unread)
    expect(wrapper.text().includes('未読')).toBe(unread)
    const mark = wrapper.find('[data-test="unread-mark"]')
    expect(mark.exists() ? mark.attributes('aria-hidden') : undefined).toBe(
      unread ? 'true' : undefined,
    )
  })

  it('書き出しは文の下に文字として出し、リンクやハッシュタグにしない', async () => {
    const excerpt = '<b>感想</b> #読書 https://example.com'
    const { wrapper } = await mountCard(notification({ type: 'post_commented', excerpt }))
    expect(wrapper.text()).toContain(excerpt)
    expect(wrapper.find('b').exists()).toBe(false)
    expect(wrapper.findAll('a')).toHaveLength(1)
    expect(wrapper.get('[data-test="notification-link"]').text()).not.toContain(excerpt)
  })

  it('書き出しが null なら行を足さない', async () => {
    const { wrapper } = await mountCard(notification({ excerpt: '書き出し' }))
    const line = wrapper.findAll('*').find((part) => part.text() === '書き出し')
    expect(line).toBeDefined()
    await wrapper.setProps({ item: notification({ excerpt: null }) })
    expect(wrapper.text()).not.toContain('書き出し')
    expect(wrapper.element.contains(line!.element)).toBe(false)
  })

  it.each(['post_liked', 'event_applied', 'group_join_approved'] as const)(
    '%s の名前と題名は HTML にしない',
    async (type) => {
      const { wrapper } = await mountCard(
        notification({
          type,
          actor: { id: 2, username: 'hanako', displayName: '<b>はなこ</b>', iconUrl: null },
          subjectText: '<b>読書会</b>',
        }),
      )
      expect(wrapper.text()).toContain(
        type === 'group_join_approved' ? '<b>読書会</b>' : '<b>はなこ</b>',
      )
      expect(wrapper.text().includes('<b>読書会</b>')).toBe(type !== 'post_liked')
      expect(wrapper.find('b').exists()).toBe(false)
    },
  )

  it('time に相対日時・datetime、乗せると正確な日本時間を出す', async () => {
    const item = notification()
    const { wrapper } = await mountCard(item)
    const time = wrapper.get('time')
    expect(time.text()).toBe('3分前')
    expect(time.attributes('datetime')).toBe(item.createdAt)
    expect(time.attributes('title') ?? time.element.closest('[title]')?.getAttribute('title')).toBe(
      formatExact(item.createdAt),
    )
  })

  it.each([
    ['event_applied', 'person'],
    ['event_canceled', 'event'],
    ['group_join_approved', 'group'],
  ] as const)('%s の飾りには読み上げる名前を付けない (%s)', async (type, mark) => {
    const { wrapper } = await mountCard(
      notification({
        type,
        actor: {
          id: 2,
          username: 'h',
          displayName: '人',
          iconUrl: 'https://example.com/icon.webp',
        },
      }),
    )
    expect(wrapper.findAll('img').map((img) => img.attributes('alt'))).toEqual(
      mark === 'person' ? [''] : [],
    )
    expect(wrapper.findAll('[aria-hidden="true"]').some((part) => part.text().includes('読'))).toBe(
      mark === 'group',
    )
    expect(wrapper.find('[aria-label="人"], [aria-label="読書会"]').exists()).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(mark === 'event')
  })

  it('人がなければ初期のアイコンと「だれか」を出す', async () => {
    const { wrapper } = await mountCard(notification({ actor: null }))
    expect(wrapper.text()).toContain('だれかさん')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('svg').exists()).toBe(true)
  })
})
