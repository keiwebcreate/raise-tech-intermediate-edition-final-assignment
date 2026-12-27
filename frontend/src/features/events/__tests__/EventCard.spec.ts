import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventCard from '../EventCard.vue'
import { eventDetail, eventSummary } from './fixtures'
import { mountPart } from '../../posts/__tests__/mountPosts'
import { book } from '../../books/__tests__/fixtures'
import { post } from '../../posts/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'

describe('EventCard', () => {
  beforeEach(() => {
    stubBrowserForVuetify()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('操作の返事と読み直しの知らせを親へ渡す', async () => {
    const { wrapper } = await mountPart(EventCard, {
      postId: 83,
      event: eventDetail(),
      detail: true,
      book: null,
    })
    const actions = wrapper.getComponent({ name: 'EventActions' })
    expect(actions.props('postId')).toBe(83)
    const result = eventDetail({ myRole: 'participating' })
    actions.vm.$emit('change', result)
    actions.vm.$emit('stale')
    await flushPromises()
    expect(wrapper.emitted('event-change')).toEqual([[result]])
    expect(wrapper.emitted('event-stale')).toEqual([[]])
  })

  it.each([
    ['venue', '渋谷のカフェ'],
    ['online', 'オンライン'],
  ] as const)('%s の題名・日時・場所・人数と課題本を1つだけ出す', async (locationType, place) => {
    const { wrapper } = await mountPart(EventCard, {
      postId: 1,
      event: eventSummary({ locationType, venue: locationType === 'venue' ? place : null }),
      book,
    })
    expect(wrapper.find('[data-test="event-card"]').exists()).toBe(true)
    expect(wrapper.get('[data-test="event-title"]').text()).toBe('1月の読書会')
    expect(wrapper.get('[data-test="event-period"]').text()).toBe('2027年1月10日（日）14:00〜16:00')
    expect(wrapper.get('[data-test="event-place"]').text()).toBe(place)
    expect(wrapper.get('[data-test="event-status"]').text()).toBe('残り3席')
    expect(wrapper.get('[data-test="event-count"]').text()).toBe('（参加 3/6人）')
    expect(wrapper.findAll(`a[href="/books/${book.id}"]`)).toHaveLength(1)
    expect(
      wrapper.find('[data-test="event-card"]').find(`a[href="/books/${book.id}"]`).exists(),
    ).toBe(true)
    expect(wrapper.find('[data-test="event-role"]').exists()).toBe(false)
  })

  it.each([
    ['host', '開催者'],
    ['participating', '参加予定'],
    ['waiting', 'キャンセル待ち（3番目）'],
  ] as const)('%s の立場を出す', async (myRole, text) => {
    const { wrapper } = await mountPart(EventCard, {
      postId: 1,
      event: eventSummary({ myRole, myWaitingNumber: 3 }),
      book: null,
    })
    expect(wrapper.get('[data-test="event-role"]').text()).toBe(text)
    expect(wrapper.find('a[href^="/books/"]').exists()).toBe(false)
  })

  it('一覧には URL・締め切り・参加者・操作を出さない（詳細の値を渡されても）', async () => {
    const { wrapper } = await mountPart(EventCard, {
      postId: 1,
      event: eventDetail({
        onlineUrl: 'https://secret.example/a',
        participantsPreview: [post().author],
      }),
      book: null,
    })
    for (const name of ['url', 'deadline', 'participants', 'actions'])
      expect(wrapper.find(`[data-test="event-${name}"]`).exists()).toBe(false)
    expect(wrapper.html()).not.toContain('https://secret.example/a')
  })

  it('詳細は締め切りと参加者を出し、人数と参加者は押せない', async () => {
    const { wrapper } = await mountPart(EventCard, {
      postId: 1,
      event: eventDetail({ participantsPreview: [post().author] }),
      detail: true,
      book: null,
    })
    expect(wrapper.get('[data-test="event-deadline"]').text()).toBe('締め切り 1月9日（土）23:55')
    expect(
      wrapper.get('[data-test="event-participants"]').text() +
        wrapper.get('[data-test="event-participants"]').html(),
    ).toContain('たろう')
    for (const name of ['count', 'participants']) {
      const node = wrapper.get(`[data-test="event-${name}"]`)
      expect(['BUTTON', 'A']).not.toContain(node.element.tagName)
      expect(node.find('button').exists()).toBe(false)
    }
    expect(wrapper.find('[data-test="event-actions"]').exists()).toBe(true)
  })

  it('詳細でも URL がなく、参加者0人なら両方出さない', async () => {
    const { wrapper } = await mountPart(EventCard, {
      postId: 1,
      event: eventDetail(),
      detail: true,
      book: null,
    })
    expect(wrapper.find('[data-test="event-url"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="event-participants"]').exists()).toBe(false)
  })

  it('https の URL は安全な別タブのリンクと参加者限定の説明にする', async () => {
    const onlineUrl = 'https://meet.example/reading'
    const { wrapper } = await mountPart(EventCard, {
      postId: 1,
      event: eventDetail({ myRole: 'participating', onlineUrl }),
      detail: true,
      book: null,
    })
    const node = wrapper.get('[data-test="event-url"]')
    const link = node.element.tagName === 'A' ? node : node.get('a')
    expect(link.attributes('href')).toBe(onlineUrl)
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')?.split(' ').sort()).toEqual(['noopener', 'noreferrer'])
    expect(wrapper.text()).toContain('（参加者だけに表示）')
  })

  it.each(['javascript:alert(1)', 'http://meet.example/a'])(
    '%s は文字だけ出し、リンクにしない',
    async (onlineUrl) => {
      const { wrapper } = await mountPart(EventCard, {
        postId: 1,
        event: eventDetail({ onlineUrl }),
        detail: true,
        book: null,
      })
      expect(wrapper.get('[data-test="event-url"]').text()).toContain(onlineUrl)
      expect(wrapper.find(`a[href="${onlineUrl}"]`).exists()).toBe(false)
    },
  )
})
