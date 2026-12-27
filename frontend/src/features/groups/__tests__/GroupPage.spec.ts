import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as followApi from '@/features/follows/followApi'
import { useFollowStore } from '@/features/follows/followStore'
import UserListItem from '@/features/follows/UserListItem.vue'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import type { CursorPage } from '@/shared/useCursorList'
import { user } from '../../follows/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import * as groupsApi from '../groupsApi'
import { group, member } from './fixtures'

vi.mock('../groupsApi')
vi.mock('@/features/follows/followApi')

const fetchGroup = vi.mocked(groupsApi.fetchGroup)
const fetchMembers = vi.mocked(groupsApi.fetchGroupMembers)
const joinGroup = vi.mocked(groupsApi.joinGroup)
const leaveGroup = vi.mocked(groupsApi.leaveGroup)

type Members = CursorPage<groupsApi.GroupMember>
const page = (items: groupsApi.GroupMember[], nextCursor: string | null = null): Members => ({
  items,
  nextCursor,
})

const owner = member({
  user: user({ id: 3, username: 'suzu', displayName: '鈴木' }),
  isOwner: true,
})
const hanako = member()

const NOT_FOUND = 'このグループは見つかりません'
const LOCKED = 'このグループの投稿はメンバーだけが見られます'

const action = () => body().find('[data-test="group-action"]')
const rows = () => body().findAll('[data-test="member"]')
const names = () =>
  rows()
    .map((row) => row.text())
    .join(' ')

const membersOnly = () => new ApiError(409, 'GROUP_MEMBERS_ONLY', LOCKED)
const groupNotFound = () => new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)

// 返事を待たせておくための Promise
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

async function open(values: Partial<groupsApi.Group> = {}) {
  fetchGroup.mockResolvedValue(group(values))
  const mounted = await mountScreen('/groups/5')
  const snackbar = useSnackbarStore(mounted.pinia)
  // メンバーの行のフォローのボタンも確認のダイアログを持つので、退会の方を選ぶ
  const leaveConfirm = () =>
    mounted.wrapper
      .findAllComponents(ConfirmDialog)
      .find((dialog) => dialog.props('confirmLabel') === '退会する')
  return { ...mounted, snackbar, leaveConfirm }
}

// 立場のボタンを押す。退会だけは、確認の「退会する」まで押す
async function press(kind: 'join' | 'request' | 'withdraw' | 'leave') {
  await click('[data-test="group-action"]')
  if (kind === 'leave') await click('[data-test="confirm"]')
}

describe('GroupPage（S-12 グループのページ）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchMembers.mockResolvedValue(page([owner, hanako]))
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('出すもの', () => {
    it('名前・参加方法・説明・メンバー数・管理者を出し、見出しに名前を入れる', async () => {
      const { pinia } = await open({ description: '1行目\n2行目' })

      expect(fetchGroup).toHaveBeenCalledWith(5)
      expect(body().get('h2[data-test="group-name"]').text()).toBe('SF 読書会')
      expect(body().get('[data-test="group-policy"]').text()).toBe('誰でも入れる')
      expect(body().get('[data-test="group-description"]').element.textContent).toContain(
        '1行目\n2行目',
      )
      expect(body().get('[data-test="group-count"]').text()).toBe('メンバー 24人')
      const link = body().get('[data-test="group-owner"]')
      expect(link.attributes('href')).toBe('/users/suzu')
      expect(link.text()).toContain('鈴木')
      expect(usePageTitleStore(pinia).current).toEqual({ path: '/groups/5', title: 'SF 読書会' })
    })

    it('承認制は「承認制」。説明がなければ出さない', async () => {
      await open({ joinPolicy: 'approval', description: null })

      expect(body().get('[data-test="group-policy"]').text()).toBe('承認制')
      expect(body().find('[data-test="group-description"]').exists()).toBe(false)
    })

    it('読み込み中はスケルトン', async () => {
      fetchGroup.mockReturnValue(new Promise(() => {}))

      const { wrapper } = await mountScreen('/groups/5')

      expect(wrapper.find('.v-skeleton-loader').exists()).toBe(true)
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it.each([
      ['open', null, '参加する'],
      ['open', 'pending', '申請を取り下げる'],
      ['open', 'member', '退会する'],
      ['open', 'owner', null],
      ['approval', null, '参加を申請する'],
      ['approval', 'pending', '申請を取り下げる'],
      ['approval', 'member', '退会する'],
      ['approval', 'owner', '設定'],
    ] as const)('%s × %s のボタンは %s', async (joinPolicy, myStatus, label) => {
      await open({ joinPolicy, myStatus })

      const buttons = body().findAll('[data-test="group-action"]')
      expect(buttons.map((button) => button.text())).toEqual(label === null ? [] : [label])
    })

    it('「設定」はグループの設定へのリンク', async () => {
      await open({ joinPolicy: 'approval', myStatus: 'owner' })

      expect(action().attributes('href')).toBe('/groups/5/settings')
    })
  })

  describe('メンバー', () => {
    it.each([
      ['open', null],
      ['open', 'pending'],
      ['open', 'member'],
      ['open', 'owner'],
      ['approval', 'member'],
      ['approval', 'owner'],
    ] as const)('%s × %s はメンバーを読んで出す', async (joinPolicy, myStatus) => {
      await open({ joinPolicy, myStatus })

      expect(fetchMembers).toHaveBeenCalledWith(5, null)
      expect(rows()).toHaveLength(2)
      expect(body().find('[data-test="members-locked"]').exists()).toBe(false)
    })

    it.each([null, 'pending'] as const)(
      '承認制で %s なら、API を呼ばずに「メンバーだけが見られます」',
      async (myStatus) => {
        await open({ joinPolicy: 'approval', myStatus })

        expect(body().get('[data-test="members-locked"]').text()).toBe(LOCKED)
        expect(fetchMembers).not.toHaveBeenCalled()
        expect(rows()).toHaveLength(0)
      },
    )

    it('管理者だけに「管理者」の印を、UserListItem の外に付ける', async () => {
      const { wrapper } = await open()

      expect(rows()[0]!.get('[data-test="member-owner"]').text()).toBe('管理者')
      expect(rows()[1]!.find('[data-test="member-owner"]').exists()).toBe(false)
      const item = wrapper.findAllComponents(UserListItem)[0]!.element
      const mark = body().get('[data-test="member-owner"]').element
      expect(item.contains(mark)).toBe(false)
      expect(mark.closest('li')!.contains(item)).toBe(true)
    })

    it('管理者の行にも、フォローのボタンを出す', async () => {
      await open()

      expect(rows()[0]!.get('[data-test="follow-label"]').text()).toBe('フォローする')
      expect(rows()[1]!.get('[data-test="follow-label"]').text()).toBe('フォローする')
    })

    it('読んだ人の状態を、フォローのストアに教える', async () => {
      fetchMembers.mockResolvedValue(page([member({ user: user({ following: true }) })]))

      const { pinia } = await open()

      expect(useFollowStore(pinia).isFollowing(user({ following: false }))).toBe(true)
    })

    it('読み始めたあとに押したフォローは、届いた古い値で戻さない', async () => {
      const members = deferred<Members>()
      fetchMembers.mockReturnValue(members.promise)
      const { pinia } = await open()
      const follows = useFollowStore(pinia)

      follows.set(user(), true)
      await flushPromises()
      members.resolve(page([hanako]))
      await flushPromises()

      expect(follows.isFollowing(user())).toBe(true)
    })

    it('下まで来たら続きを読んで足す', async () => {
      fetchMembers
        .mockResolvedValueOnce(page([owner], 'next'))
        .mockResolvedValueOnce(page([hanako]))
      const { wrapper } = await open()

      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()

      expect(fetchMembers).toHaveBeenLastCalledWith(5, 'next')
      expect(rows()).toHaveLength(2)
    })
  })

  describe('読み込みの失敗', () => {
    it('ないグループは「このグループは見つかりません」', async () => {
      fetchGroup.mockRejectedValue(groupNotFound())

      await mountScreen('/groups/5')

      expect(body().text()).toContain(NOT_FOUND)
      expect(action().exists()).toBe(false)
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it('グループの失敗は「読み込みに失敗しました」で、もう一度読める', async () => {
      fetchGroup
        .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
        .mockResolvedValue(group())
      await mountScreen('/groups/5')
      expect(body().text()).toContain('読み込みに失敗しました')

      await click('[data-test="reload"]')

      expect(fetchGroup).toHaveBeenCalledTimes(2)
      expect(body().get('[data-test="group-name"]').text()).toBe('SF 読書会')
      expect(rows()).toHaveLength(2)
    })

    it('メンバーの失敗は、グループを残して、もう一度読める', async () => {
      fetchMembers.mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
      await open()
      expect(body().text()).toContain('読み込みに失敗しました')
      expect(body().find('[data-test="group-name"]').exists()).toBe(true)

      await click('[data-test="reload-members"]')

      expect(fetchMembers).toHaveBeenCalledTimes(2)
      expect(rows()).toHaveLength(2)
    })
  })

  describe('押したとき（成功）', () => {
    it('「参加する」は確認なしですぐ送り、返事の Group に置き換えてメンバーを読み直す', async () => {
      joinGroup.mockResolvedValue(group({ myStatus: 'member', memberCount: 25 }))
      const { snackbar } = await open()

      await press('join')

      expect(joinGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('参加しました')
      expect(action().text()).toBe('退会する')
      expect(body().get('[data-test="group-count"]').text()).toBe('メンバー 25人')
      expect(fetchMembers).toHaveBeenCalledTimes(2)
    })

    it('「参加を申請する」は確認なしで送り、「参加を申請しました」。メンバーは読まない', async () => {
      joinGroup.mockResolvedValue(group({ joinPolicy: 'approval', myStatus: 'pending' }))
      const { snackbar } = await open({ joinPolicy: 'approval' })

      await press('request')

      expect(joinGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('参加を申請しました')
      expect(action().text()).toBe('申請を取り下げる')
      expect(body().get('[data-test="members-locked"]').text()).toBe(LOCKED)
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it('申請したら返事が member だったときは「参加しました」で、メンバーを読む', async () => {
      joinGroup.mockResolvedValue(group({ myStatus: 'member' }))
      const { snackbar } = await open({ joinPolicy: 'approval' })

      await press('request')

      expect(snackbar.message).toBe('参加しました')
      expect(action().text()).toBe('退会する')
      expect(fetchMembers).toHaveBeenCalledWith(5, null)
      expect(rows()).toHaveLength(2)
    })

    it('参加を押したら返事が pending だったときは「参加を申請しました」で、名前を消す', async () => {
      joinGroup.mockResolvedValue(group({ joinPolicy: 'approval', myStatus: 'pending' }))
      const { snackbar } = await open()
      expect(rows()).toHaveLength(2)

      await press('join')

      expect(snackbar.message).toBe('参加を申請しました')
      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
      expect(body().find('[data-test="members-locked"]').exists()).toBe(true)
    })

    it('返事が owner なら、画面の下の文言は出さない', async () => {
      joinGroup.mockResolvedValue(group({ myStatus: 'owner' }))
      const { snackbar } = await open()

      await press('join')

      expect(snackbar.message).toBe('')
      expect(snackbar.visible).toBe(false)
      expect(action().exists()).toBe(false)
    })

    it('「申請を取り下げる」は確認なしで送る', async () => {
      leaveGroup.mockResolvedValue(group({ joinPolicy: 'approval' }))
      const { snackbar } = await open({ joinPolicy: 'approval', myStatus: 'pending' })

      await press('withdraw')

      expect(leaveGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('申請を取り下げました')
      expect(action().text()).toBe('参加を申請する')
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it('「退会する」は確かめる（赤の「退会する」）。確かめるまで送らない', async () => {
      const { leaveConfirm } = await open({ myStatus: 'member' })

      await click('[data-test="group-action"]')

      expect(body().text()).toContain('『SF 読書会』を退会しますか？')
      expect(leaveConfirm()!.props('confirmLabel')).toBe('退会する')
      expect(leaveConfirm()!.props('danger')).toBe(true)
      expect(leaveGroup).not.toHaveBeenCalled()
    })

    it('確認で「キャンセル」なら送らない', async () => {
      const { leaveConfirm, snackbar } = await open({ myStatus: 'member' })

      await click('[data-test="group-action"]')
      await click('[data-test="cancel"]')

      expect(leaveGroup).not.toHaveBeenCalled()
      expect(leaveConfirm()!.props('modelValue')).toBe(false)
      expect(action().text()).toBe('退会する')
      expect(snackbar.message).toBe('')
    })

    it('誰でも入れるグループを退会すると、メンバーを読み直す', async () => {
      leaveGroup.mockResolvedValue(group({ memberCount: 23 }))
      const { snackbar, leaveConfirm } = await open({ myStatus: 'member' })
      fetchMembers.mockResolvedValue(page([owner]))

      await press('leave')

      expect(leaveGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('グループを退会しました')
      expect(action().text()).toBe('参加する')
      expect(body().get('[data-test="group-count"]').text()).toBe('メンバー 23人')
      expect(fetchMembers).toHaveBeenCalledTimes(2)
      expect(rows()).toHaveLength(1)
      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
    })

    it('承認制を退会すると、メンバーの名前が消える（読み直さない）', async () => {
      leaveGroup.mockResolvedValue(group({ joinPolicy: 'approval' }))
      const { snackbar } = await open({ joinPolicy: 'approval', myStatus: 'member' })
      expect(names()).toContain('花子')

      await press('leave')

      expect(snackbar.message).toBe('グループを退会しました')
      expect(action().text()).toBe('参加を申請する')
      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
      expect(body().find('[data-test="members-locked"]').exists()).toBe(true)
      expect(fetchMembers).toHaveBeenCalledTimes(1)
    })

    it('参加を続けて押しても、1回だけ送る', async () => {
      joinGroup.mockReturnValue(new Promise(() => {}))
      await open()

      await click('[data-test="group-action"]')
      await click('[data-test="group-action"]')

      expect(joinGroup).toHaveBeenCalledTimes(1)
    })

    it('退会の確認を続けて押しても1回だけ送り、送っているあいだは loading', async () => {
      const reply = deferred<groupsApi.Group>()
      leaveGroup.mockReturnValue(reply.promise)
      const { leaveConfirm } = await open({ myStatus: 'member' })

      await click('[data-test="group-action"]')
      await click('[data-test="confirm"]')
      await click('[data-test="confirm"]')

      expect(leaveGroup).toHaveBeenCalledTimes(1)
      expect(leaveConfirm()!.props('loading')).toBe(true)
      expect(leaveConfirm()!.props('modelValue')).toBe(true)

      reply.resolve(group())
      await flushPromises()

      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
    })
  })

  describe('押したとき（失敗）', () => {
    const kinds = [
      { kind: 'join', values: {}, label: '参加する' },
      { kind: 'request', values: { joinPolicy: 'approval' }, label: '参加を申請する' },
      {
        kind: 'withdraw',
        values: { joinPolicy: 'approval', myStatus: 'pending' },
        label: '申請を取り下げる',
      },
      { kind: 'leave', values: { myStatus: 'member' }, label: '退会する' },
    ] as const
    const send = (kind: (typeof kinds)[number]['kind']) =>
      kind === 'join' || kind === 'request' ? joinGroup : leaveGroup

    const failures = [
      {
        status: 409,
        code: 'USER_CHANGED',
        message: '別のアカウントです',
        shown: '別のアカウントです',
      },
      { status: 500, code: 'INTERNAL_ERROR', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      { status: 503, code: 'UNKNOWN', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      {
        status: null,
        code: 'NETWORK_ERROR',
        message: NETWORK_ERROR_MESSAGE,
        shown: NETWORK_ERROR_MESSAGE,
      },
      {
        status: 422,
        code: 'OWNER_CANNOT_LEAVE',
        message: '管理者は退会できません',
        shown: '管理者は退会できません',
      },
    ]

    it.each(kinds.flatMap((item) => failures.map((failure) => ({ ...item, ...failure }))))(
      '$kind の $status $code は「$shown」で、今の表示のまま',
      async ({ kind, values, label, status, code, message, shown }) => {
        send(kind).mockRejectedValue(new ApiError(status, code, message))
        const { snackbar, leaveConfirm } = await open(values)
        const memberCalls = fetchMembers.mock.calls.length

        await press(kind)

        expect(snackbar.message).toBe(shown)
        expect(action().text()).toBe(label)
        expect(action().attributes('disabled')).toBeUndefined()
        expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
        // 読み直しは、新しい人の Cookie で送られることがあるので、しない
        expect(fetchGroup).toHaveBeenCalledTimes(1)
        expect(fetchMembers).toHaveBeenCalledTimes(memberCalls)

        await press(kind)
        expect(send(kind)).toHaveBeenCalledTimes(2)
      },
    )

    it.each(kinds)(
      '$kind の 404 は、文言を出さずに「このグループは見つかりません」',
      async ({ kind, values }) => {
        send(kind).mockRejectedValue(groupNotFound())
        const { snackbar } = await open(values)

        await press(kind)

        expect(body().text()).toContain(NOT_FOUND)
        expect(snackbar.message).toBe('')
        expect(action().exists()).toBe(false)
        expect(rows()).toHaveLength(0)
        expect(body().text()).not.toContain('花子')
      },
    )
  })

  describe('返事を待つ間に移ったとき', () => {
    const other = group({ id: 8, name: '別のグループ' })
    const byId = () =>
      fetchGroup.mockImplementation(async (id: number) => (id === 8 ? other : group()))

    it.each(['success', 'failure'] as const)(
      '別のグループへ移ったら、返事（%s）は使わず、文言も出さない',
      async (result) => {
        const reply = deferred<groupsApi.Group>()
        joinGroup.mockReturnValueOnce(reply.promise)
        const { router, snackbar } = await open()
        byId()
        await click('[data-test="group-action"]')

        await router.push('/groups/8')
        await flushPromises()
        if (result === 'success') reply.resolve(group({ myStatus: 'member' }))
        else reply.reject(new ApiError(500, 'INTERNAL_ERROR', '中の失敗'))
        await flushPromises()

        expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
        expect(action().text()).toBe('参加する')
        expect(snackbar.message).toBe('')
      },
    )

    it('前のグループの送っている印は片づけるので、移った先でも押せる', async () => {
      joinGroup.mockReturnValue(new Promise(() => {}))
      const { router } = await open()
      byId()
      await click('[data-test="group-action"]')

      await router.push('/groups/8')
      await flushPromises()
      expect(action().attributes('disabled')).toBeUndefined()
      await click('[data-test="group-action"]')

      expect(joinGroup).toHaveBeenLastCalledWith(8)
      expect(joinGroup).toHaveBeenCalledTimes(2)
    })

    it('別の画面へ移ったら、返事は使わず、文言も出さない', async () => {
      const reply = deferred<groupsApi.Group>()
      joinGroup.mockReturnValue(reply.promise)
      const { router, snackbar } = await open()
      await click('[data-test="group-action"]')

      await router.push('/no-such-page')
      await flushPromises()
      reply.resolve(group({ myStatus: 'member' }))
      await flushPromises()

      expect(snackbar.message).toBe('')
    })

    it('別のグループへ移ったら、開いている確認は閉じる', async () => {
      const { router, leaveConfirm } = await open({ myStatus: 'member' })
      byId()
      await click('[data-test="group-action"]')
      expect(leaveConfirm()!.props('modelValue')).toBe(true)

      await router.push('/groups/8')
      await flushPromises()

      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
      expect(leaveGroup).not.toHaveBeenCalled()
    })
  })

  describe('URL の id が変わったら', () => {
    const other = group({ id: 8, name: '別のグループ' })
    const jiro = member({ user: user({ id: 4, username: 'jiro', displayName: '次郎' }) })

    it('読み直して、前のグループの中身は残さない', async () => {
      const { router, pinia } = await open()
      fetchGroup.mockResolvedValue(other)
      fetchMembers.mockResolvedValue(page([jiro]))

      await router.push('/groups/8')
      await flushPromises()

      expect(fetchGroup).toHaveBeenLastCalledWith(8)
      expect(fetchMembers).toHaveBeenLastCalledWith(8, null)
      expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
      expect(names()).toContain('次郎')
      expect(names()).not.toContain('花子')
      expect(usePageTitleStore(pinia).current).toEqual({
        path: '/groups/8',
        title: '別のグループ',
      })
    })

    it('前のグループの返事があとから届いても、使わない', async () => {
      const late = deferred<groupsApi.Group>()
      fetchGroup.mockReturnValueOnce(late.promise).mockResolvedValue(other)
      const { router } = await mountScreen('/groups/5')

      await router.push('/groups/8')
      await flushPromises()
      late.resolve(group())
      await flushPromises()

      expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
    })

    it('前のグループのメンバーの返事があとから届いても、使わない', async () => {
      const late = deferred<Members>()
      fetchMembers.mockReturnValueOnce(late.promise).mockResolvedValue(page([jiro]))
      const { router } = await open()
      fetchGroup.mockResolvedValue(other)

      await router.push('/groups/8')
      await flushPromises()
      late.resolve(page([hanako]))
      await flushPromises()

      expect(names()).toContain('次郎')
      expect(names()).not.toContain('花子')
    })
  })

  describe('メンバーの 409 GROUP_MEMBERS_ONLY', () => {
    const joined = group({ joinPolicy: 'approval', myStatus: 'member' })
    const removed = group({ joinPolicy: 'approval', myStatus: null })

    // 最初の読み込みで断られる場合と、続きで断られる場合
    async function refused(when: 'first' | 'more') {
      if (when === 'first') {
        fetchMembers.mockRejectedValue(membersOnly())
        await mountScreen('/groups/5')
        return
      }
      fetchMembers
        .mockResolvedValueOnce(page([owner, hanako], 'next'))
        .mockRejectedValue(membersOnly())
      const { wrapper } = await mountScreen('/groups/5')
      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
    }
    const calls = { first: 1, more: 2 }

    it.each(['first', 'more'] as const)(
      '%s：グループを1回だけ読み直し、見られなければ名前を消す',
      async (when) => {
        fetchGroup.mockResolvedValueOnce(joined).mockResolvedValue(removed)

        await refused(when)

        expect(fetchGroup).toHaveBeenCalledTimes(2)
        expect(fetchMembers).toHaveBeenCalledTimes(calls[when])
        expect(body().get('[data-test="members-locked"]').text()).toBe(LOCKED)
        expect(action().text()).toBe('参加を申請する')
        expect(rows()).toHaveLength(0)
        expect(body().text()).not.toContain('花子')
        expect(body().find('[data-test="group-name"]').exists()).toBe(true)
      },
    )

    it.each(['first', 'more'] as const)(
      '%s：まだ見られるはずなら、メンバーの読み込みの失敗にする（自動では読み直さない）',
      async (when) => {
        fetchGroup.mockResolvedValue(joined)

        await refused(when)

        expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        expect(fetchMembers).toHaveBeenCalledTimes(calls[when])
        expect(body().find('[data-test="group-name"]').exists()).toBe(true)
      },
    )

    it.each(['first', 'more'] as const)(
      '%s：読み直しが 404 なら「このグループは見つかりません」',
      async (when) => {
        fetchGroup.mockResolvedValueOnce(joined).mockRejectedValue(groupNotFound())

        await refused(when)

        expect(body().text()).toContain(NOT_FOUND)
        expect(rows()).toHaveLength(0)
        expect(body().text()).not.toContain('花子')
        expect(fetchGroup).toHaveBeenCalledTimes(2)
      },
    )

    it.each(['first', 'more'] as const)(
      '%s：読み直しがほかの失敗なら、メンバーの読み込みの失敗にする',
      async (when) => {
        fetchGroup
          .mockResolvedValueOnce(joined)
          .mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))

        await refused(when)

        expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
        expect(body().find('[data-test="group-name"]').exists()).toBe(true)
        expect(body().text()).not.toContain(NOT_FOUND)
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        expect(fetchMembers).toHaveBeenCalledTimes(calls[when])
      },
    )
  })

  describe('メンバーの 409 のあと（続きと、押し直し）', () => {
    const joined = group({ joinPolicy: 'approval', myStatus: 'member' })
    const removed = group({ joinPolicy: 'approval', myStatus: null })
    const jiro = member({ user: user({ id: 4, username: 'jiro', displayName: '次郎' }) })
    const firstPage = page([owner, hanako], 'next')

    // 最初の読み込み、または続きで断られた所まで進める
    async function refused(when: 'first' | 'more') {
      if (when === 'first') fetchMembers.mockRejectedValue(membersOnly())
      else fetchMembers.mockResolvedValueOnce(firstPage).mockRejectedValue(membersOnly())
      const mounted = await mountScreen('/groups/5')
      if (when === 'more') await loadNext(mounted.wrapper)
      return mounted
    }
    async function loadNext(wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) {
      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
    }

    it('続きで断られても、まだ見られると確かめられたら、前の行を残す（自動では続きを読まない）', async () => {
      fetchGroup.mockResolvedValue(joined)

      const { wrapper } = await refused('more')

      expect(rows()).toHaveLength(2)
      expect(names()).toContain('花子')
      expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
      expect(wrapper.findComponent(InfiniteScroll).exists()).toBe(false)
    })

    it.each([
      { status: 500, code: 'INTERNAL_ERROR' },
      { status: null, code: 'NETWORK_ERROR' },
    ])('続きで断られ、読み直しも $code なら、前の行を消す', async ({ status, code }) => {
      fetchGroup
        .mockResolvedValueOnce(joined)
        .mockRejectedValue(new ApiError(status, code, NETWORK_ERROR_MESSAGE))

      await refused('more')

      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
      expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
    })

    it.each([
      ['first', null],
      ['more', 'next'],
    ] as const)(
      '%s：「もう一度読み込む」でまた断られたら、グループの読み直しは、押した1回につき1回だけ',
      async (when, cursor) => {
        fetchGroup.mockResolvedValue(joined)
        await refused(when)
        const groupCalls = fetchGroup.mock.calls.length
        const memberCalls = fetchMembers.mock.calls.length

        for (const times of [1, 2]) {
          await click('[data-test="reload-members"]')

          expect(fetchGroup).toHaveBeenCalledTimes(groupCalls + times)
          expect(fetchMembers).toHaveBeenCalledTimes(memberCalls + times)
          expect(fetchMembers).toHaveBeenLastCalledWith(5, cursor)
          expect(rows()).toHaveLength(when === 'more' ? 2 : 0)
        }
      },
    )

    it('続きの「もう一度読み込む」が成功したら、前の行の後ろに足す', async () => {
      fetchGroup.mockResolvedValue(joined)
      fetchMembers
        .mockResolvedValueOnce(firstPage)
        .mockRejectedValueOnce(membersOnly())
        .mockResolvedValueOnce(page([jiro]))
      const { wrapper } = await mountScreen('/groups/5')
      await loadNext(wrapper)

      await click('[data-test="reload-members"]')

      expect(rows()).toHaveLength(3)
      expect(rows()[2]!.text()).toContain('次郎')
      expect(body().find('[data-test="reload-members"]').exists()).toBe(false)
    })

    it('読み直しを待つ間に退会したら、古い読み直しの返事で戻さない', async () => {
      const late = deferred<groupsApi.Group>()
      fetchGroup.mockResolvedValueOnce(joined).mockReturnValue(late.promise)
      leaveGroup.mockResolvedValue(removed)
      await refused('more')
      expect(fetchGroup).toHaveBeenCalledTimes(2)

      await press('leave')
      late.resolve(joined)
      await flushPromises()

      expect(action().text()).toBe('参加を申請する')
      expect(body().find('[data-test="members-locked"]').exists()).toBe(true)
      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
    })
  })

  describe('退会を待つ間に別のグループへ移ったとき', () => {
    const other = group({ id: 8, name: '別のグループ', myStatus: 'member' })
    const jiro = member({ user: user({ id: 4, username: 'jiro', displayName: '次郎' }) })

    // グループ 5 で退会を送ったまま、参加しているグループ 8 へ移る
    async function leaveThenMove() {
      const reply = deferred<groupsApi.Group>()
      leaveGroup.mockReturnValueOnce(reply.promise).mockReturnValue(new Promise(() => {}))
      const mounted = await open({ myStatus: 'member' })
      await press('leave')
      fetchGroup.mockResolvedValue(other)
      fetchMembers.mockResolvedValue(page([jiro]))
      await mounted.router.push('/groups/8')
      await flushPromises()
      return { ...mounted, reply }
    }

    it.each([
      ['成功', null],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
      ['GROUP_NOT_FOUND', groupNotFound()],
    ] as const)('確認は閉じ、前の返事（%s）は使わず、文言も出さない', async (_, failure) => {
      const { reply, snackbar, leaveConfirm } = await leaveThenMove()
      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
      expect(action().attributes('disabled')).toBeUndefined()

      if (failure) reply.reject(failure)
      else reply.resolve(group())
      await flushPromises()

      expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
      expect(action().text()).toBe('退会する')
      expect(names()).toContain('次郎')
      expect(body().text()).not.toContain(NOT_FOUND)
      expect(snackbar.message).toBe('')
    })

    it('移った先で開いている退会の確認は、前の返事で閉じない', async () => {
      const { reply, leaveConfirm } = await leaveThenMove()
      await click('[data-test="group-action"]')
      expect(leaveConfirm()!.props('modelValue')).toBe(true)

      reply.resolve(group())
      await flushPromises()

      expect(leaveConfirm()!.props('modelValue')).toBe(true)
    })

    it('移った先で退会を送っている間に、前の返事が届いても、押せないまま', async () => {
      const { reply, leaveConfirm } = await leaveThenMove()
      await press('leave')
      expect(leaveGroup).toHaveBeenLastCalledWith(8)

      reply.resolve(group())
      await flushPromises()

      expect(action().attributes('disabled')).toBeDefined()
      expect(leaveConfirm()!.props('loading')).toBe(true)
    })
  })

  describe('フォーカス', () => {
    it.each(['success', 'failure'] as const)(
      '返事（%s）のあと、body にあれば立場のボタンへ移す',
      async (result) => {
        if (result === 'success') joinGroup.mockResolvedValue(group({ myStatus: 'member' }))
        else joinGroup.mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', '中の失敗'))
        await open()
        expect(document.activeElement).toBe(document.body)

        await press('join')

        await vi.waitFor(() => expect(document.activeElement).toBe(action().element))
      },
    )

    it('返事を待つ間にほかの所へ移っていたら、動かさない', async () => {
      const reply = deferred<groupsApi.Group>()
      joinGroup.mockReturnValue(reply.promise)
      await open()
      await click('[data-test="group-action"]')
      const elsewhere = document.createElement('textarea')
      document.body.append(elsewhere)
      elsewhere.focus()

      reply.resolve(group({ myStatus: 'member' }))
      await flushPromises()

      expect(action().text()).toBe('退会する')
      expect(document.activeElement).toBe(elsewhere)
    })

    it('確認を「キャンセル」で閉じたあと、立場のボタンへ移す', async () => {
      await open({ myStatus: 'member' })
      await click('[data-test="group-action"]')
      body().get<HTMLElement>('[data-test="cancel"]').element.focus()

      await click('[data-test="cancel"]')

      await vi.waitFor(() => expect(document.activeElement).toBe(action().element))
    })

    it('確認の中にフォーカスがある退会でも、返事のあと立場のボタンへ移す', async () => {
      const reply = deferred<groupsApi.Group>()
      leaveGroup.mockReturnValue(reply.promise)
      await open({ myStatus: 'member' })
      await click('[data-test="group-action"]')
      body().get<HTMLElement>('[data-test="confirm"]').element.focus()
      await click('[data-test="confirm"]')

      reply.resolve(group())
      await flushPromises()

      await vi.waitFor(() => expect(document.activeElement).toBe(action().element))
    })
  })
})
