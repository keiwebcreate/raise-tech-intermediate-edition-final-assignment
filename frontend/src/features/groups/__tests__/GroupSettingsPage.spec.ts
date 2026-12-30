import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as followApi from '@/features/follows/followApi'
import { useFollowStore } from '@/features/follows/followStore'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import type { CursorPage } from '@/shared/useCursorList'
import { user } from '../../follows/__tests__/fixtures'
import { openConfirms } from '../../posts/__tests__/postPlaceHelpers'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, mountScreen } from '../../../shared/__tests__/mountScreen'
import * as groupsApi from '../groupsApi'
import { group, joinRequest, member } from './fixtures'
import {
  descriptionBox,
  nameBox,
  openSettings,
  panel,
  radio,
  selectedTabIds,
  selectTab,
  tabId,
  tabIds,
  visible,
  type Tab,
} from './settingsHelpers'

vi.mock('../groupsApi')
vi.mock('@/features/follows/followApi')

const fetchGroup = vi.mocked(groupsApi.fetchGroup)
const fetchRequests = vi.mocked(groupsApi.fetchJoinRequests)
const approveRequest = vi.mocked(groupsApi.approveRequest)
const rejectRequest = vi.mocked(groupsApi.rejectRequest)

type Requests = CursorPage<groupsApi.GroupJoinRequest>
const page = (items: groupsApi.GroupJoinRequest[], nextCursor: string | null = null): Requests => ({
  items,
  nextCursor,
})

const hanako = joinRequest({ user: user({ bio: '本が好き' }) })
const jiro = joinRequest({ user: user({ id: 3, username: 'jiro', displayName: '次郎' }) })
const saburo = joinRequest({ user: user({ id: 4, username: 'saburo', displayName: '三郎' }) })

const mine = group({ joinPolicy: 'approval', myStatus: 'owner' })
const NOT_FOUND = 'このグループは見つかりません'
const EMPTY = '承認待ちの人はいません'

const rows = () => body().findAll('[data-test="request"]')
const usernames = () => rows().map((row) => row.text().match(/@[a-z0-9_]+/)?.[0])
const row = (name: string) => rows().find((item) => item.text().includes(`@${name}`))!
const button = (name: string, kind: 'approve' | 'reject') =>
  row(name).get<HTMLButtonElement>(`[data-test="${kind}"]`)
const heading = () => body().get<HTMLElement>('[data-test="requests-heading"]')

async function press(name: string, kind: 'approve' | 'reject') {
  await button(name, kind).trigger('click')
  await flushPromises()
}

async function open() {
  const mounted = await mountScreen('/groups/5/settings')
  return { ...mounted, snackbar: useSnackbarStore(mounted.pinia) }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

describe('GroupSettingsPage（S-13 グループの設定）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchGroup.mockResolvedValue(mine)
    fetchRequests.mockResolvedValue(page([hanako, jiro]))
    approveRequest.mockResolvedValue(member())
    rejectRequest.mockResolvedValue()
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('出すもの', () => {
    it('見出し「承認待ち」と、申請した人を出す', async () => {
      await open()

      expect(fetchGroup).toHaveBeenCalledWith(5)
      expect(fetchRequests).toHaveBeenCalledWith(5, null)
      expect(heading().text()).toBe('承認待ち')
      expect(heading().attributes('tabindex')).toBe('-1')
      expect(rows()).toHaveLength(2)
      for (const part of ['花子', '@hanako', '本が好き']) {
        expect(rows()[0]!.text()).toContain(part)
      }
      expect(rows()[0]!.find('a[href="/users/hanako"]').exists()).toBe(true)
    })

    it('ボタンは「承認する」「お断りする」で、読み上げには相手の名前を足す', async () => {
      await open()

      expect(button('hanako', 'approve').text()).toBe('承認する')
      expect(button('hanako', 'approve').attributes('aria-label')).toBe('承認する（@hanako）')
      expect(button('hanako', 'reject').text()).toBe('お断りする')
      expect(button('hanako', 'reject').attributes('aria-label')).toBe('お断りする（@hanako）')
    })

    it('フォローのボタンは出さない', async () => {
      await open()

      expect(body().find('[data-test="follow-label"]').exists()).toBe(false)
    })

    it('読んだ人の状態を、フォローのストアに教える', async () => {
      fetchRequests.mockResolvedValue(page([joinRequest({ user: user({ following: true }) })]))

      const { pinia } = await open()

      expect(useFollowStore(pinia).isFollowing(user({ following: false }))).toBe(true)
    })

    it('読み始めたあとに押したフォローは、届いた古い値で戻さない', async () => {
      const requests = deferred<Requests>()
      fetchRequests.mockReturnValue(requests.promise)
      const { pinia } = await open()
      const follows = useFollowStore(pinia)

      follows.set(user(), true)
      await flushPromises()
      requests.resolve(page([hanako]))
      await flushPromises()

      expect(follows.isFollowing(user())).toBe(true)
    })

    it('承認待ちが0人なら「承認待ちの人はいません」', async () => {
      fetchRequests.mockResolvedValue(page([]))

      await open()

      expect(fetchRequests).toHaveBeenCalledWith(5, null)
      expect(body().text()).toContain(EMPTY)
    })

    it('下まで来たら続きを読んで足す', async () => {
      fetchRequests
        .mockResolvedValueOnce(page([hanako], 'next'))
        .mockResolvedValueOnce(page([jiro]))
      const { wrapper } = await open()

      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()

      expect(fetchRequests).toHaveBeenLastCalledWith(5, 'next')
      expect(usernames()).toEqual(['@hanako', '@jiro'])
    })
  })

  describe('管理者でないとき・失敗', () => {
    it.each(['member', 'pending', null] as const)(
      'myStatus が %s なら「このグループは見つかりません」で、申請は読まない',
      async (myStatus) => {
        fetchGroup.mockResolvedValue(group({ joinPolicy: 'approval', myStatus }))

        await open()

        expect(body().text()).toContain(NOT_FOUND)
        expect(fetchRequests).not.toHaveBeenCalled()
        expect(body().find('[data-test="requests-heading"]').exists()).toBe(false)
      },
    )

    it('ないグループは「このグループは見つかりません」で、申請は読まない', async () => {
      fetchGroup.mockRejectedValue(new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND))

      await open()

      expect(body().text()).toContain(NOT_FOUND)
      expect(fetchRequests).not.toHaveBeenCalled()
    })

    // 失敗の出し方は、全画面の決まり（screen-design.md 3.5）
    it.each(['group', 'requests'] as const)(
      '%s の読み込みの失敗は「読み込みに失敗しました」で、もう一度読める',
      async (target) => {
        const failure = new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE)
        if (target === 'group') fetchGroup.mockRejectedValueOnce(failure)
        else fetchRequests.mockRejectedValueOnce(failure)
        await open()
        expect(body().text()).toContain('読み込みに失敗しました')
        expect(body().text()).not.toContain(EMPTY)
        const reload = body()
          .findAll('button')
          .find((item) => item.text() === 'もう一度読み込む')!

        await reload.trigger('click')
        await flushPromises()

        expect(rows()).toHaveLength(2)
      },
    )
  })

  describe('承認する・お断りする', () => {
    it.each([
      ['approve', '花子さんの参加を承認しました'],
      ['reject', '花子さんの申請をお断りしました'],
    ] as const)('%s は確認なしで送り、「%s」で行を消す', async (kind, message) => {
      const { snackbar } = await open()

      await press('hanako', kind)

      const sent = kind === 'approve' ? approveRequest : rejectRequest
      const other = kind === 'approve' ? rejectRequest : approveRequest
      expect(sent).toHaveBeenCalledWith(5, 'hanako')
      expect(other).not.toHaveBeenCalled()
      expect(snackbar.message).toBe(message)
      expect(usernames()).toEqual(['@jiro'])
    })

    it.each(['approve', 'reject'] as const)(
      '%s：取り下げられた申請は、サーバーの文言を出して行を消す',
      async (kind) => {
        const gone = new ApiError(404, 'JOIN_REQUEST_NOT_FOUND', 'この申請は取り下げられました')
        approveRequest.mockRejectedValue(gone)
        rejectRequest.mockRejectedValue(gone)
        const { snackbar } = await open()

        await press('hanako', kind)

        expect(snackbar.message).toBe('この申請は取り下げられました')
        expect(usernames()).toEqual(['@jiro'])
      },
    )

    it.each(['approve', 'reject'] as const)(
      '%s：グループがなくなっていたら、文言を出さずに「このグループは見つかりません」',
      async (kind) => {
        const gone = new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)
        approveRequest.mockRejectedValue(gone)
        rejectRequest.mockRejectedValue(gone)
        const { snackbar } = await open()

        await press('hanako', kind)

        expect(body().text()).toContain(NOT_FOUND)
        expect(snackbar.message).toBe('')
        expect(rows()).toHaveLength(0)
      },
    )

    const failures = [
      {
        status: 409,
        code: 'USER_CHANGED',
        message: '別のアカウントです',
        shown: '別のアカウントです',
      },
      {
        status: null,
        code: 'NETWORK_ERROR',
        message: NETWORK_ERROR_MESSAGE,
        shown: NETWORK_ERROR_MESSAGE,
      },
      {
        status: 422,
        code: 'VALIDATION_ERROR',
        message: '確認してください',
        shown: '確認してください',
      },
      { status: 500, code: 'INTERNAL_ERROR', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      { status: 503, code: 'UNKNOWN', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
    ]
    it.each(
      (['approve', 'reject'] as const).flatMap((kind) =>
        failures.map((failure) => ({ kind, ...failure })),
      ),
    )(
      '$kind の $status $code は「$shown」で、行を残す',
      async ({ kind, status, code, message, shown }) => {
        approveRequest.mockRejectedValue(new ApiError(status, code, message))
        rejectRequest.mockRejectedValue(new ApiError(status, code, message))
        const { snackbar } = await open()

        await press('hanako', kind)

        expect(snackbar.message).toBe(shown)
        expect(usernames()).toEqual(['@hanako', '@jiro'])
        expect(button('hanako', 'approve').attributes('disabled')).toBeUndefined()
        expect(button('hanako', 'reject').attributes('disabled')).toBeUndefined()
        expect(fetchGroup).toHaveBeenCalledTimes(1)
        expect(fetchRequests).toHaveBeenCalledTimes(1)
      },
    )

    it.each(['approve', 'reject'] as const)(
      '%s を押している間は、その人の2つのボタンだけを押せなくする。別の人は同時に押せる',
      async (kind) => {
        approveRequest.mockReturnValue(new Promise(() => {}))
        rejectRequest.mockReturnValue(new Promise(() => {}))
        await open()

        await press('hanako', kind)
        await press('hanako', kind)

        const sent = kind === 'approve' ? approveRequest : rejectRequest
        expect(sent).toHaveBeenCalledTimes(1)
        expect(button('hanako', 'approve').attributes('disabled')).toBeDefined()
        expect(button('hanako', 'reject').attributes('disabled')).toBeDefined()
        expect(button('jiro', 'approve').attributes('disabled')).toBeUndefined()
        expect(button('jiro', 'reject').attributes('disabled')).toBeUndefined()

        await press('jiro', kind)

        expect(sent).toHaveBeenLastCalledWith(5, 'jiro')
        expect(sent).toHaveBeenCalledTimes(2)
      },
    )
  })

  describe('返事の前に、ほかのグループや画面へ移ったとき', () => {
    const other = group({ id: 8, joinPolicy: 'approval', myStatus: 'owner' })
    const kinds = ['approve', 'reject'] as const
    const outcomes = [
      ['成功', null],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
      [
        'JOIN_REQUEST_NOT_FOUND',
        new ApiError(404, 'JOIN_REQUEST_NOT_FOUND', 'この申請は取り下げられました'),
      ],
      ['GROUP_NOT_FOUND', new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)],
    ] as const
    const cases = kinds.flatMap((kind) =>
      outcomes.map(([outcome, failure]) => ({ kind, outcome, failure })),
    )

    // 承認・お断りの返事を、あとで届ける
    function holdReply(kind: (typeof kinds)[number]) {
      let resolve!: () => void
      let reject!: (reason: unknown) => void
      const promise = new Promise<void>((done, fail) => {
        resolve = done
        reject = fail
      })
      if (kind === 'approve') {
        approveRequest.mockReturnValueOnce(promise.then(() => member()))
      } else {
        rejectRequest.mockReturnValueOnce(promise)
      }
      return async (failure: ApiError | null) => {
        if (failure) reject(failure)
        else resolve()
        await flushPromises()
      }
    }

    // 花子さんは、両方のグループに申請している（前の返事で行が消えると分かるように）
    beforeEach(() => {
      fetchGroup.mockImplementation(async (id) => (id === 8 ? other : mine))
      fetchRequests.mockImplementation(async (id) => page([hanako, id === 8 ? saburo : jiro]))
    })

    async function move(router: Awaited<ReturnType<typeof open>>['router'], path: string) {
      await router.push(path)
      await flushPromises()
    }

    it('URL の id が変わったら読み直して、前のグループの行は残さない', async () => {
      const { router } = await open()

      await move(router, '/groups/8/settings')

      expect(fetchGroup).toHaveBeenLastCalledWith(8)
      expect(fetchRequests).toHaveBeenLastCalledWith(8, null)
      expect(usernames()).toEqual(['@hanako', '@saburo'])
    })

    it.each(cases)(
      '$kind の返事（$outcome）が、別のグループへ移ったあとに届いても、使わず、文言も出さない',
      async ({ kind, failure }) => {
        const settle = holdReply(kind)
        const { router, snackbar } = await open()
        await press('hanako', kind)
        await move(router, '/groups/8/settings')

        await settle(failure)

        expect(usernames()).toEqual(['@hanako', '@saburo'])
        expect(button('hanako', 'approve').attributes('disabled')).toBeUndefined()
        expect(button('hanako', 'reject').attributes('disabled')).toBeUndefined()
        expect(body().text()).not.toContain(NOT_FOUND)
        expect(snackbar.message).toBe('')
      },
    )

    it.each(cases)(
      '$kind の返事（$outcome）が、ほかの画面へ移ったあとに届いたら、文言を出さない',
      async ({ kind, failure }) => {
        const settle = holdReply(kind)
        const { router, snackbar } = await open()
        await press('hanako', kind)
        await move(router, '/no-such-page')

        await settle(failure)

        expect(router.currentRoute.value.path).toBe('/no-such-page')
        expect(snackbar.message).toBe('')
      },
    )

    it.each(kinds)(
      '%s：移った先で同じ人を送っている間は、前の返事が届いても押せないまま',
      async (kind) => {
        const settle = holdReply(kind)
        approveRequest.mockReturnValue(new Promise(() => {}))
        rejectRequest.mockReturnValue(new Promise(() => {}))
        const { router } = await open()
        await press('hanako', kind)
        await move(router, '/groups/8/settings')
        await press('hanako', kind)

        await settle(null)

        expect(button('hanako', 'approve').attributes('disabled')).toBeDefined()
        expect(button('hanako', 'reject').attributes('disabled')).toBeDefined()
      },
    )

    it.each([
      ['管理者でない', null],
      ['見つからない', new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)],
    ] as const)('前のグループの返事（%s）があとから届いても、使わない', async (_, failure) => {
      let resolve!: (value: groupsApi.Group) => void
      let reject!: (reason: unknown) => void
      fetchGroup.mockReturnValueOnce(
        new Promise((done, fail) => {
          resolve = done
          reject = fail
        }),
      )
      const { router } = await open()
      await move(router, '/groups/8/settings')

      if (failure) reject(failure)
      else resolve(group({ joinPolicy: 'approval', myStatus: null }))
      await flushPromises()

      expect(body().text()).not.toContain(NOT_FOUND)
      expect(usernames()).toEqual(['@hanako', '@saburo'])
      expect(fetchRequests).not.toHaveBeenCalledWith(5, null)
    })

    it('前のグループの申請の一覧があとから届いても、使わない', async () => {
      const late = deferred<Requests>()
      fetchRequests.mockReturnValueOnce(late.promise)
      const { router } = await open()
      await move(router, '/groups/8/settings')

      late.resolve(page([jiro]))
      await flushPromises()

      expect(usernames()).toEqual(['@hanako', '@saburo'])
    })
  })

  describe('グループがなくなったあとに届いた返事', () => {
    it.each([
      ['成功', null],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
    ] as const)('ほかの人の返事（%s）は使わず、文言も出さない', async (_, failure) => {
      let resolve!: () => void
      let reject!: (reason: unknown) => void
      // 次郎さんを先に押して待たせ、花子さんで「見つからない」を受ける
      approveRequest.mockImplementation((_id, username) =>
        username === 'jiro'
          ? new Promise((done, fail) => {
              resolve = () => done(member())
              reject = fail
            })
          : Promise.reject(new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)),
      )
      const { snackbar } = await open()
      await press('jiro', 'approve')
      await press('hanako', 'approve')
      expect(body().text()).toContain(NOT_FOUND)

      if (failure) reject(failure)
      else resolve()
      await flushPromises()

      expect(body().text()).toContain(NOT_FOUND)
      expect(rows()).toHaveLength(0)
      expect(snackbar.message).toBe('')
    })
  })

  describe('最後の行と続き', () => {
    it.each(['approve', 'reject'] as const)(
      '%sの返事が開き直しの読み込み中に届いたら再読込し、古い一覧を戻さない',
      async (kind) => {
        const approved = deferred<groupsApi.GroupMember>()
        const rejected = deferred<void>()
        if (kind === 'approve') approveRequest.mockReturnValueOnce(approved.promise)
        else rejectRequest.mockReturnValueOnce(rejected.promise)
        await open()
        await press('hanako', kind)
        await selectTab('edit')
        const stale = deferred<Requests>()
        fetchRequests.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(page([jiro]))
        await selectTab('requests')
        expect(fetchRequests).toHaveBeenCalledTimes(2)
        if (kind === 'approve') approved.resolve(member())
        else rejected.resolve()
        await flushPromises()
        expect(fetchRequests).toHaveBeenCalledTimes(3)
        expect(usernames()).toEqual(['@jiro'])
        stale.resolve(page([hanako, jiro]))
        await flushPromises()
        expect(usernames()).toEqual(['@jiro'])
      },
    )

    it('続きがなければ「承認待ちの人はいません」', async () => {
      fetchRequests.mockResolvedValue(page([hanako]))
      await open()

      await press('hanako', 'approve')

      expect(rows()).toHaveLength(0)
      expect(body().text()).toContain(EMPTY)
    })

    // IntersectionObserver はここでは用意しないので、続きは画面が自分で呼んだときだけ読まれる
    it('続きがあれば、最後の行が消えたときに読む', async () => {
      fetchRequests
        .mockResolvedValueOnce(page([hanako], 'next'))
        .mockResolvedValueOnce(page([jiro]))
      await open()

      await press('hanako', 'reject')

      expect(fetchRequests).toHaveBeenLastCalledWith(5, 'next')
      expect(fetchRequests).toHaveBeenCalledTimes(2)
      expect(usernames()).toEqual(['@jiro'])
      expect(body().text()).not.toContain(EMPTY)
    })

    it('続きを読んでいる間に行を消しても、消した行は戻らない', async () => {
      const more = deferred<Requests>()
      fetchRequests
        .mockResolvedValueOnce(page([hanako, jiro], 'next'))
        .mockReturnValueOnce(more.promise)
      const { wrapper } = await open()
      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()

      await press('hanako', 'approve')
      more.resolve(page([saburo]))
      await flushPromises()

      expect(usernames()).toEqual(['@jiro', '@saburo'])
    })
  })

  describe('フォーカス', () => {
    const gone = new ApiError(404, 'JOIN_REQUEST_NOT_FOUND', 'この申請は取り下げられました')

    it.each(['approve', 'reject', 'gone'] as const)(
      '行が消えたとき、body にあれば見出しへ移す（%s）',
      async (result) => {
        if (result === 'gone') approveRequest.mockRejectedValue(gone)
        await open()
        expect(document.activeElement).toBe(document.body)

        await press('hanako', result === 'reject' ? 'reject' : 'approve')

        await vi.waitFor(() => expect(document.activeElement).toBe(heading().element))
      },
    )

    it('消える行の中にあれば、見出しへ移す', async () => {
      await open()
      button('hanako', 'approve').element.focus()

      await press('hanako', 'approve')

      await vi.waitFor(() => expect(document.activeElement).toBe(heading().element))
    })

    it('返事を待つ間に別の人のボタンへ移っていたら、動かさない', async () => {
      const reply = deferred<groupsApi.GroupMember>()
      approveRequest.mockReturnValue(reply.promise)
      await open()
      await press('hanako', 'approve')
      const other = button('jiro', 'approve').element
      other.focus()

      reply.resolve(member())
      await flushPromises()

      expect(usernames()).toEqual(['@jiro'])
      expect(document.activeElement).toBe(other)
    })
  })

  describe('タブ（#114）', () => {
    const fetchMembers = vi.mocked(groupsApi.fetchGroupMembers)
    const gone = () => new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)
    const owned = (joinPolicy: groupsApi.JoinPolicy) =>
      fetchGroup.mockResolvedValue(group({ joinPolicy, myStatus: 'owner' }))

    beforeEach(() => {
      fetchMembers.mockResolvedValue({ items: [member({ isOwner: true })], nextCursor: null })
    })

    // ほかの画面から設定へ来た形にする（「戻る」の行き先で、履歴が増えていないと分かる）
    async function visit(path = '/groups/5/settings') {
      const mounted = await openSettings('/no-such-page')
      await mounted.router.push(path)
      await flushPromises()
      return mounted
    }

    it.each([
      {
        joinPolicy: 'approval' as const,
        tabs: ['requests', 'edit', 'members'] as const,
        labels: ['承認待ち', '基本情報', 'メンバー'],
      },
      {
        joinPolicy: 'open' as const,
        tabs: ['edit', 'members'] as const,
        labels: ['基本情報', 'メンバー'],
      },
    ])('$joinPolicy のグループのタブは、この順', async ({ joinPolicy, tabs, labels }) => {
      owned(joinPolicy)

      await openSettings()

      expect(tabIds()).toEqual(tabs.map(tabId))
      expect(
        body()
          .findAll('[role="tab"]')
          .map((tab) => tab.text()),
      ).toEqual(labels)
    })

    it.each([
      { joinPolicy: 'approval', query: '', shown: 'requests' },
      { joinPolicy: 'approval', query: '?tab=unknown', shown: 'requests' },
      { joinPolicy: 'approval', query: '?tab=requests', shown: 'requests' },
      { joinPolicy: 'approval', query: '?tab=edit', shown: 'edit' },
      { joinPolicy: 'approval', query: '?tab=members', shown: 'members' },
      { joinPolicy: 'open', query: '', shown: 'edit' },
      { joinPolicy: 'open', query: '?tab=unknown', shown: 'edit' },
      { joinPolicy: 'open', query: '?tab=requests', shown: 'edit' },
      { joinPolicy: 'open', query: '?tab=members', shown: 'members' },
    ] as const)(
      '$joinPolicy で「$query」を開くと「$shown」のタブで、URL にも tab が入る',
      async ({ joinPolicy, query, shown }) => {
        owned(joinPolicy)

        const { router } = await openSettings(`/groups/5/settings${query}`)

        await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe(shown))
        expect(router.currentRoute.value.path).toBe('/groups/5/settings')
        expect(selectedTabIds()).toEqual([tabId(shown)])
        expect(panel(shown).isVisible()).toBe(true)
        // 「承認待ち」のタブがないグループでは、申請を読まない
        expect(joinPolicy === 'open' && fetchRequests.mock.calls.length > 0).toBe(false)
      },
    )

    it.each([
      ['approval', 'requests'],
      ['open', 'edit'],
    ] as const)(
      '%s：tab がないときの URL は置きかえる（履歴を増やさない）',
      async (policy, tab) => {
        owned(policy)
        const { router } = await visit()
        await vi.waitFor(() => expect(router.currentRoute.value.query.tab).toBe(tab))

        router.back()

        await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
      },
    )

    it('タブの切り替えは URL の tab を置きかえるだけで、グループは読み直さない', async () => {
      const { router } = await visit()

      for (const tab of ['edit', 'members', 'requests', 'edit'] as Tab[]) {
        await selectTab(tab)
        expect(router.currentRoute.value.query.tab).toBe(tab)
        expect(selectedTabIds()).toEqual([tabId(tab)])
        expect(panel(tab).isVisible()).toBe(true)
      }
      expect(fetchGroup).toHaveBeenCalledTimes(1)
      router.back()

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
    })

    it('「承認待ち」は、開くたびにはじめから読む', async () => {
      fetchRequests
        .mockResolvedValueOnce(page([hanako, jiro]))
        .mockResolvedValueOnce(page([saburo]))
      await openSettings('/groups/5/settings?tab=requests')

      await selectTab('edit')
      expect(visible('[data-test="request"]')).toHaveLength(0)
      await selectTab('requests')

      expect(fetchRequests.mock.calls).toEqual([
        [5, null],
        [5, null],
      ])
      expect(usernames()).toEqual(['@saburo'])
    })

    it.each(['成功', 'GROUP_NOT_FOUND'] as const)(
      'タブを速く替えたとき、前に開いたときの返事（%s）は使わない',
      async (result) => {
        let resolve!: (value: Requests) => void
        let reject!: (reason: unknown) => void
        fetchRequests
          .mockReturnValueOnce(
            new Promise((done, fail) => {
              resolve = done
              reject = fail
            }),
          )
          .mockResolvedValue(page([saburo]))
        await openSettings('/groups/5/settings?tab=requests')
        await selectTab('edit')
        await selectTab('requests')

        if (result === '成功') resolve(page([hanako]))
        else reject(gone())
        await flushPromises()

        expect(usernames()).toEqual(['@saburo'])
        expect(body().text()).not.toContain(NOT_FOUND)
      },
    )

    it('前に開いたときの続きの返事は、開き直した一覧に足さない', async () => {
      const late = deferred<Requests>()
      fetchRequests
        .mockResolvedValueOnce(page([hanako], 'next'))
        .mockReturnValueOnce(late.promise)
        .mockResolvedValue(page([saburo]))
      const { wrapper } = await openSettings('/groups/5/settings?tab=requests')
      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
      await selectTab('edit')
      await selectTab('requests')

      late.resolve(page([jiro]))
      await flushPromises()

      expect(usernames()).toEqual(['@saburo'])
    })

    it.each(['requests', 'members'] as const)(
      '「基本情報」の書きかけは、%s のタブへ行っても確認を出さず、戻ると残っている',
      async (other) => {
        const { router } = await openSettings('/groups/5/settings?tab=edit')
        await nameBox().setValue('書きかけの名前')
        await descriptionBox().setValue('書きかけの説明')
        await radio('open').setValue()

        await selectTab(other)
        expect(router.currentRoute.value.query.tab).toBe(other)
        expect(openConfirms()).toHaveLength(0)
        await selectTab('edit')

        expect(nameBox().element.value).toBe('書きかけの名前')
        expect(descriptionBox().element.value).toBe('書きかけの説明')
        expect(radio('open').element.checked).toBe(true)
      },
    )

    it.each(
      (['member', 'pending', null] as const).flatMap((myStatus) =>
        (['requests', 'edit', 'members'] as const).map((tab) => ({ myStatus, tab })),
      ),
    )(
      'myStatus=$myStatus が ?tab=$tab を開いても、タブも名前も中身も出さない',
      async ({ myStatus, tab }) => {
        fetchGroup.mockResolvedValue(
          group({
            name: '秘密の読書会',
            description: '秘密の説明',
            joinPolicy: 'approval',
            myStatus,
          }),
        )

        await openSettings(`/groups/5/settings?tab=${tab}`)

        expect(body().text()).toContain(NOT_FOUND)
        expect(tabIds()).toEqual([])
        expect(body().text()).not.toContain('秘密の')
        expect(body().find('input[name="name"]').exists()).toBe(false)
        expect(fetchRequests).not.toHaveBeenCalled()
        expect(fetchMembers).not.toHaveBeenCalled()
      },
    )

    it.each(['はじめ', '続き'] as const)(
      '承認待ちの%sの読み込みが GROUP_NOT_FOUND なら「見つかりません」で、タブも名前も残さない',
      async (when) => {
        if (when === 'はじめ') fetchRequests.mockRejectedValue(gone())
        else fetchRequests.mockResolvedValueOnce(page([hanako], 'next')).mockRejectedValue(gone())

        const { wrapper } = await openSettings('/groups/5/settings?tab=requests')
        // 続きの場合は、先に行が出ている
        expect(usernames()).toEqual(when === '続き' ? ['@hanako'] : [])
        if (when === '続き') {
          wrapper.findComponent(InfiniteScroll).vm.$emit('load')
          await flushPromises()
        }

        expect(body().text()).toContain(NOT_FOUND)
        expect(body().text()).not.toContain('花子')
        expect(body().text()).not.toContain('読み込みに失敗しました')
        expect(rows()).toHaveLength(0)
        expect(tabIds()).toEqual([])
      },
    )

    it.each(['はじめ', '続き'] as const)(
      '別のグループへ移ったあとの、前の%sの GROUP_NOT_FOUND は使わない',
      async (when) => {
        const late = deferred<Requests>()
        const failing = late.promise.then(() => Promise.reject(gone()))
        if (when === 'はじめ') fetchRequests.mockReturnValueOnce(failing)
        else
          fetchRequests.mockResolvedValueOnce(page([hanako], 'next')).mockReturnValueOnce(failing)
        const { wrapper, router } = await openSettings('/groups/5/settings?tab=requests')
        if (when === '続き') {
          wrapper.findComponent(InfiniteScroll).vm.$emit('load')
          await flushPromises()
        }
        fetchGroup.mockResolvedValue(group({ id: 8, joinPolicy: 'approval', myStatus: 'owner' }))
        fetchRequests.mockResolvedValue(page([saburo]))
        await router.push('/groups/8/settings?tab=requests')
        await flushPromises()

        late.resolve(page([]))
        await flushPromises()

        expect(body().text()).not.toContain(NOT_FOUND)
        expect(usernames()).toEqual(['@saburo'])
      },
    )
  })
})
