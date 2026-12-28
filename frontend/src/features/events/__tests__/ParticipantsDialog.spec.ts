import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { useFollowStore } from '@/features/follows/followStore'
import * as followApi from '@/features/follows/followApi'
import UserListItem from '@/features/follows/UserListItem.vue'
import { user } from '@/features/follows/__tests__/fixtures'
import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import ParticipantsDialog from '../ParticipantsDialog.vue'
import * as eventsApi from '../eventsApi'
import type { EventParticipants } from '../eventsApi'

vi.mock('../eventsApi')
vi.mock('@/features/follows/followApi')

const host = user({ id: 1, username: 'taro', displayName: '開催者さん', isMe: true })
const participant = user({ id: 2, username: 'hanako', displayName: '花子' })
const waiter = user({ id: 3, username: 'jiro', displayName: '次郎' })
const result = (values: Partial<EventParticipants> = {}): EventParticipants => ({
  host,
  participants: [participant],
  waitingCount: 1,
  waiting: [{ number: 1, user: waiter }],
  ...values,
})

describe('ParticipantsDialog（#92）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(eventsApi.fetchParticipants).mockResolvedValue(result())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function setup() {
    const mounted = await mountPart(ParticipantsDialog, { postId: 92, modelValue: false })
    await mounted.wrapper.setProps({
      'onUpdate:modelValue': (value: boolean) =>
        void mounted.wrapper.setProps({ modelValue: value }),
    })
    const open = async () => {
      await mounted.wrapper.setProps({ modelValue: true })
      await flushPromises()
    }
    return { ...mounted, open }
  }

  it('開くまで読まず、開催者・参加者・待ちを見出しと UserListItem で出す', async () => {
    const { wrapper, open } = await setup()
    expect(eventsApi.fetchParticipants).not.toHaveBeenCalled()
    await open()
    expect(eventsApi.fetchParticipants).toHaveBeenCalledExactlyOnceWith(92)
    expect(body().get('[role="dialog"]').attributes('aria-label')).toBe('参加者の一覧')
    expect(body().get('h2').text()).toBe('参加者の一覧')
    expect(body().get('[data-test="participants-host"] h3').text()).toBe('開催者')
    expect(body().get('[data-test="participants-list"] h3').text()).toBe('参加者（1人）')
    expect(body().get('[data-test="participants-waiting"] h3').text()).toBe('キャンセル待ち（1人）')
    expect(body().get('[data-test="participants-waiting"]').text()).toContain('1番目')
    expect(wrapper.findAllComponents(UserListItem).map((item) => item.props('user'))).toEqual([
      host,
      participant,
      waiter,
    ])
  })

  it('参加者を申し込んだ順に出す', async () => {
    vi.mocked(eventsApi.fetchParticipants).mockResolvedValue(
      result({ participants: [participant, waiter], waitingCount: 0 }),
    )
    const { open } = await setup()
    await open()
    expect(body().get('[data-test="participants-list"] h3').text()).toBe('参加者（2人）')
    expect(
      body()
        .get('[data-test="participants-list"]')
        .findAll('a.name')
        .map((link) => link.text()),
    ).toEqual(['花子', '次郎'])
  })

  it('ほかの人への返事に waiting がなければ人数だけで名前を出さない', async () => {
    const { waiting: _waiting, ...other } = result({ waitingCount: 2 })
    vi.mocked(eventsApi.fetchParticipants).mockResolvedValue(other)
    const { open } = await setup()
    await open()
    const section = body().get('[data-test="participants-waiting"]')
    expect(section.text()).toBe('キャンセル待ち（2人）')
    expect(section.find('a').exists()).toBe(false)
    expect(body().text()).not.toContain('次郎')
  })

  it('0人は専用の文を出し、待ち0人なら見出しごと出さない', async () => {
    vi.mocked(eventsApi.fetchParticipants).mockResolvedValue(
      result({ participants: [], waitingCount: 0, waiting: [] }),
    )
    const { open } = await setup()
    await open()
    expect(body().get('[data-test="participants-list"] h3').text()).toBe('参加者（0人）')
    expect(body().get('[data-test="participants-list"]').text()).toContain('まだ参加者はいません')
    expect(body().find('[data-test="participants-waiting"]').exists()).toBe(false)
    expect(body().get('[data-test="participants-host"]').text()).toContain('開催者さん')
  })

  it('待ちが100人より多ければ、先頭100人と残りの人数を出す', async () => {
    const waiting = Array.from({ length: 100 }, (_, index) => ({
      number: index + 1,
      user: user({ id: index + 10, username: `wait${index}`, displayName: `待ち${index + 1}` }),
    }))
    vi.mocked(eventsApi.fetchParticipants).mockResolvedValue(result({ waiting, waitingCount: 103 }))
    const { open } = await setup()
    await open()
    const section = body().get('[data-test="participants-waiting"]')
    expect(section.get('h3').text()).toBe('キャンセル待ち（103人）')
    expect(section.findAll('a.name')).toHaveLength(100)
    expect(section.text()).toContain('1番目')
    expect(section.text()).toContain('100番目')
    expect(section.text()).toContain('ほか3人')
  })

  it('開くたびに読み直す', async () => {
    const { open } = await setup()
    await open()
    await click('[data-test="close-participants"]')
    vi.mocked(eventsApi.fetchParticipants).mockResolvedValue(result({ participants: [waiter] }))
    await open()
    expect(eventsApi.fetchParticipants).toHaveBeenCalledTimes(2)
    expect(body().get('[data-test="participants-list"]').text()).toContain('次郎')
    expect(body().get('[data-test="participants-list"]').text()).not.toContain('花子')
  })

  it.each([false, true])(
    '閉じたあと・開き直したあと=%s の古い返事は使わず学習もしない',
    async (reopen) => {
      let finish!: (value: EventParticipants) => void
      vi.mocked(eventsApi.fetchParticipants).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      const { open, pinia } = await setup()
      const learn = vi.spyOn(useFollowStore(pinia), 'learn')
      await open()
      await click('[data-test="close-participants"]')
      if (reopen) await open()
      learn.mockClear()
      finish(result({ participants: [user({ displayName: '古い返事' })] }))
      await flushPromises()
      expect(body().text()).not.toContain('古い返事')
      expect(learn).not.toHaveBeenCalled()
    },
  )

  it('待つ間にアカウントが替わったら、返事を使わず閉じる', async () => {
    let finish!: (value: EventParticipants) => void
    vi.mocked(eventsApi.fetchParticipants).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { open, pinia, wrapper } = await setup()
    const learn = vi.spyOn(useFollowStore(pinia), 'learn')
    await open()
    const auth = useAuthStore(pinia)
    auth.user = { ...auth.user!, id: 99 }
    finish(result({ participants: [user({ displayName: '別の人の返事' })] }))
    await flushPromises()
    expect(wrapper.props('modelValue')).toBe(false)
    expect(body().text()).not.toContain('別の人の返事')
    expect(learn).not.toHaveBeenCalled()
  })

  it.each([
    new ApiError(500, 'INTERNAL_ERROR', '失敗'),
    new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
  ])('失敗は読み直せる（%s）', async (error) => {
    vi.mocked(eventsApi.fetchParticipants).mockRejectedValueOnce(error)
    const { open } = await setup()
    await open()
    expect(body().get('[role="alert"]').text()).toBe('読み込みに失敗しました')
    await click('[data-test="reload-participants"]')
    expect(eventsApi.fetchParticipants).toHaveBeenCalledTimes(2)
    expect(body().text()).toContain('花子')
  })

  it('404 はサーバーの文言だけで読み直しボタンがない', async () => {
    vi.mocked(eventsApi.fetchParticipants).mockRejectedValue(
      new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
    )
    const { open } = await setup()
    await open()
    expect(body().get('[role="alert"]').text()).toBe('この投稿は見つかりません')
    expect(body().find('[data-test="reload-participants"]').exists()).toBe(false)
  })

  it.each([false, true])('名前のリンクで閉じる（同じプロフィール=%s）', async (samePage) => {
    const { open, router, wrapper } = await setup()
    if (samePage) await router.push('/users/hanako')
    await open()
    await click('[data-test="participants-list"] a.name')
    expect(wrapper.props('modelValue')).toBe(false)
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/hanako'))
  })

  it.each(['ctrlKey', 'metaKey', 'shiftKey'])(
    '%s で別タブを開くときは閉じない',
    async (modifier) => {
      const { open, wrapper } = await setup()
      await open()
      await body()
        .get('[data-test="participants-list"] a.name')
        .trigger('click', { [modifier]: true })
      expect(wrapper.props('modelValue')).toBe(true)
    },
  )

  it('フォローボタンでは閉じない', async () => {
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
    const { open, wrapper } = await setup()
    await open()
    await click('[data-test="participants-list"] [data-test="follow-label"]')
    expect(wrapper.props('modelValue')).toBe(true)
    expect(body().get('[data-test="participants-list"]').text()).toContain('フォロー中')
  })

  it.each([320, 800])('幅%dではスマホだけ全画面', async (width) => {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
    const { open, wrapper } = await setup()
    await open()
    expect(wrapper.getComponent({ name: 'VDialog' }).props('fullscreen')).toBe(width === 320)
  })

  it('送信前の mark で開催者・参加者・待つ人の全員を学習する', async () => {
    const people = [host, participant, waiter].map((person) => ({ ...person, following: true }))
    vi.mocked(eventsApi.fetchParticipants).mockResolvedValue(
      result({
        host: people[0]!,
        participants: [people[1]!],
        waiting: [{ number: 1, user: people[2]! }],
      }),
    )
    const { open, pinia } = await setup()
    const follows = useFollowStore(pinia)
    const mark = vi.spyOn(follows, 'mark')
    const learn = vi.spyOn(follows, 'learn')
    await open()
    expect(mark).toHaveBeenCalledTimes(1)
    expect(learn).toHaveBeenCalledExactlyOnceWith(people, mark.mock.results[0]?.value)
    expect(mark.mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(eventsApi.fetchParticipants).mock.invocationCallOrder[0]!,
    )
    for (const person of people)
      expect(follows.isFollowing({ ...person, following: false })).toBe(true)
  })
})
