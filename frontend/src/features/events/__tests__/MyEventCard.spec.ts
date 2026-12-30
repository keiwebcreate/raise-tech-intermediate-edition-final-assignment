import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MyEventCard from '../MyEventCard.vue'
import CancelParticipationButton from '../CancelParticipationButton.vue'
import { eventDetail, eventSummary } from './fixtures'
import { eventPost } from './myEventsFixtures'
import { mountPart } from '../../posts/__tests__/mountPosts'
import { book } from '../../books/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { ApiError } from '@/shared/api/errors'

describe('MyEventCard', () => {
  beforeEach(() => {
    stubBrowserForVuetify()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.getSelection()?.removeAllRanges()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('複製（EV-10）', () => {
    it.each(
      (['open', 'full', 'closed', 'ongoing', 'ended', 'canceled'] as const).flatMap((status) =>
        (['host', 'participating', 'waiting', null] as const).map((myRole) => ({ status, myRole })),
      ),
    )('$status × $myRole は開催者だけ複製できる', async ({ status, myRole }) => {
      const { wrapper } = await mountPart(MyEventCard, {
        post: eventPost({ mine: false, event: eventSummary({ status, myRole }) }),
      })
      expect(wrapper.find('[data-test="copy-event"]').exists()).toBe(myRole === 'host')
    })

    it.each([false, true])(
      'copying=%s で押しても詳細へ移らず、複製を1回知らせる',
      async (copying) => {
        const { wrapper, router } = await mountPart(MyEventCard, {
          post: eventPost({ id: 92, event: eventSummary({ myRole: 'host' }) }),
          copying,
        })
        const push = vi.spyOn(router, 'push')
        const button = wrapper.get('[data-test="copy-event"]')
        expect(button.text()).toBe('複製')
        expect(button.attributes('id')).toBe('copy-event-92')
        expect(button.attributes('aria-label')).toBe('複製（1月の読書会）')
        expect(button.attributes('disabled')).toBeUndefined()
        expect(button.classes()).toContain('rounded-pill')
        expect(button.classes()).toContain('v-btn--variant-outlined')
        expect(button.classes()).toContain('text-primary')
        expect(button.classes().includes('v-btn--loading')).toBe(copying)
        if (copying) {
          // loading のボタンを押すと親へ抜けるブラウザの動きを再現する。
          button.element.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        } else {
          await button.trigger('click')
        }
        await flushPromises()
        expect(wrapper.emitted('copy')).toEqual(copying ? undefined : [[]])
        expect(push).not.toHaveBeenCalled()
      },
    )
  })

  it('題名・課題本・立場を1つずつ出し、本文・いいね・メニュー・開催者・URL は出さない', async () => {
    const secret = 'https://secret.example/reading'
    const { wrapper } = await mountPart(MyEventCard, {
      post: eventPost({
        id: 99,
        content: '出さない本文',
        event: eventDetail({ onlineUrl: secret, myRole: 'participating' }),
      }),
    })
    expect(wrapper.get('[data-test="event-link"]').attributes('href')).toBe('/posts/99')
    expect(wrapper.get('[data-test="event-link"]').text()).toBe('1月の読書会')
    expect(wrapper.findAll('[data-test="event-role"]')).toHaveLength(1)
    expect(wrapper.get('[data-test="event-role"]').text()).toBe('参加予定')
    expect(wrapper.findAll(`a[href="/books/${book.id}"]`)).toHaveLength(1)
    for (const text of ['出さない本文', 'たろう', secret, '複製'])
      expect(wrapper.html()).not.toContain(text)
    for (const name of [
      'content',
      'like',
      'post-menu',
      'event-url',
      'event-deadline',
      'event-participants',
    ])
      expect(wrapper.find(`[data-test="${name}"]`).exists()).toBe(false)
    expect(wrapper.find('a[href^="/users/"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label*="メニュー"]').exists()).toBe(false)
  })

  it('カードの余白を押すと投稿の詳細へ移る', async () => {
    const { wrapper, router } = await mountPart(MyEventCard, { post: eventPost({ id: 99 }) })
    await wrapper.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/posts/99'))
  })

  it.each(['title', 'book', 'button', 'selection'] as const)(
    '%s からはカード自身の移動を呼ばない',
    async (target) => {
      const { wrapper, router } = await mountPart(MyEventCard, {
        post: eventPost({ id: 99 }),
        cancelable: true,
      })
      const push = vi.spyOn(router, 'push')
      if (target === 'selection') {
        const range = document.createRange()
        range.selectNodeContents(wrapper.get('[data-test="event-title"]').element)
        window.getSelection()!.addRange(range)
        await wrapper.trigger('click')
      } else {
        const selector =
          target === 'title'
            ? '[data-test="event-link"]'
            : target === 'book'
              ? `a[href="/books/${book.id}"]`
              : '[data-test="event-action"]'
        // リンク自身の移動は止め、親に届いたクリックによる余分な移動だけを見る。
        const event = new MouseEvent('click', { bubbles: true, cancelable: true })
        event.preventDefault()
        wrapper.get(selector).element.dispatchEvent(event)
      }
      await flushPromises()
      expect(window.getSelection()?.toString() ?? '').toBe(
        target === 'selection' ? '1月の読書会' : '',
      )
      expect(push).not.toHaveBeenCalled()
    },
  )

  it.each(
    (['open', 'full', 'closed', 'ongoing', 'ended', 'canceled'] as const).flatMap((status) =>
      ([null, 'host', 'participating', 'waiting'] as const).map((myRole) => ({ status, myRole })),
    ),
  )('$status × $myRole は取り消せる場合だけボタンを出す', async ({ status, myRole }) => {
    const { wrapper } = await mountPart(MyEventCard, {
      post: eventPost({ event: eventSummary({ status, myRole }) }),
      cancelable: true,
    })
    const shown =
      ['open', 'full', 'closed'].includes(status) &&
      (myRole === 'participating' || myRole === 'waiting')
    expect(wrapper.find('[data-test="event-action"]').exists()).toBe(shown)
  })

  it.each([undefined, false])('cancelable=%s は取り消しを出さない', async (cancelable) => {
    const { wrapper } = await mountPart(MyEventCard, { post: eventPost(), cancelable })
    expect(wrapper.find('[data-test="event-action"]').exists()).toBe(false)
  })

  it('取り消しの返事と失敗を、そのまま使う側へ渡す', async () => {
    const { wrapper } = await mountPart(MyEventCard, {
      post: eventPost({ id: 99 }),
      cancelable: true,
    })
    const button = wrapper.getComponent(CancelParticipationButton)
    expect(button.props('postId')).toBe(99)
    const result = eventDetail()
    const failure = new ApiError(409, 'EVENT_STARTED', '開始したイベントは取り消し・変更できません')
    button.vm.$emit('canceled', result)
    button.vm.$emit('failed', failure)
    expect(wrapper.emitted('canceled')).toEqual([[result]])
    expect(wrapper.emitted('failed')).toEqual([[failure]])
  })
})
