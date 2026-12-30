// グループの設定の「メンバー」タブ：メンバーを外す（#114 の 4・実装②）。
// 画面（/groups/5/settings?tab=members）を開いて、出るもの・URL・API の呼び出しで確かめる
import { enableAutoUnmount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import type { CursorPage } from '@/shared/useCursorList'
import { user } from '../../follows/__tests__/fixtures'
import { dismiss, openConfirms } from '../../posts/__tests__/postPlaceHelpers'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import * as groupsApi from '../groupsApi'
import { group, joinRequest, member } from './fixtures'
import {
  accept,
  cancelButton,
  confirmButton,
  confirmMessage,
  deferred,
  LOAD_FAILED,
  nameBox,
  NOT_FOUND,
  openSettings,
  panel,
  selectedTabIds,
  selectTab,
  startMove,
  tabId,
  tabIds,
} from './settingsHelpers'

vi.mock('@/features/follows/followApi')
vi.mock('../groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../groupsApi')>()),
  fetchGroup: vi.fn<typeof groupsApi.fetchGroup>(),
  fetchGroupMembers: vi.fn<typeof groupsApi.fetchGroupMembers>(),
  fetchJoinRequests: vi.fn<typeof groupsApi.fetchJoinRequests>(),
  approveRequest: vi.fn<typeof groupsApi.approveRequest>(),
  removeGroupMember: vi.fn<(id: number, username: string) => Promise<void>>(),
}))

const fetchGroup = vi.mocked(groupsApi.fetchGroup)
const fetchMembers = vi.mocked(groupsApi.fetchGroupMembers)
const removeGroupMember = vi.mocked(groupsApi.removeGroupMember)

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
const jiro = member({ user: user({ id: 4, username: 'jiro', displayName: '次郎' }) })
const saburo = member({ user: user({ id: 6, username: 'saburo', displayName: '三郎' }) })

const mine = group({ joinPolicy: 'open', myStatus: 'owner' })
const REMOVED = '花子さんをグループから外しました'
const ALREADY_GONE = '花子さんは、もうメンバーではありません'
const gone = () => new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)
const userGone = () => new ApiError(404, 'USER_NOT_FOUND', 'このアカウントは存在しません')

const rows = () => panel('members').findAll('li')
const usernames = () => rows().map((row) => row.text().match(/@[A-Za-z0-9_]+/)?.[0])
const row = (name: string) => rows().find((item) => item.text().includes(`@${name}`))!
const removeButton = (name: string) =>
  row(name).get<HTMLButtonElement>('[data-test="remove-member"]')

async function pressRemove(name: string) {
  await removeButton(name).trigger('click')
  await flushPromises()
}

async function remove(name: string) {
  await pressRemove(name)
  await accept()
}

async function readMore(wrapper: VueWrapper) {
  wrapper
    .findAllComponents(InfiniteScroll)
    .find((scroll) => panel('members').element.contains(scroll.element))!
    .vm.$emit('load')
  await flushPromises()
}

const open = () => openSettings('/groups/5/settings?tab=members')

describe('グループの設定の「メンバー」タブ（#114・実装②）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchGroup.mockResolvedValue(mine)
    fetchMembers.mockResolvedValue(page([owner, hanako, jiro]))
    vi.mocked(groupsApi.fetchJoinRequests).mockResolvedValue({ items: [], nextCursor: null })
    removeGroupMember.mockResolvedValue()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('出すもの', () => {
    it('管理者を含むメンバーを、返事の順に出す', async () => {
      await open()

      expect(fetchMembers).toHaveBeenCalledExactlyOnceWith(5, null)
      expect(usernames()).toEqual(['@suzu', '@hanako', '@jiro'])
      expect(row('hanako').text()).toContain('花子')
      expect(row('hanako').find('a[href="/users/hanako"]').exists()).toBe(true)
    })

    it('管理者の行は「管理者」の印だけで、ほかの人の行に「外す」。フォローのボタンはない', async () => {
      await open()

      expect(row('suzu').text()).toContain('管理者')
      expect(row('suzu').findAll('button')).toHaveLength(0)
      for (const name of ['hanako', 'jiro']) {
        expect(row(name).text()).not.toContain('管理者')
        expect(removeButton(name).text()).toBe('外す')
        expect(removeButton(name).attributes('aria-label')).toBe(`外す（@${name}）`)
      }
      expect(panel('members').findAll('[data-test="remove-member"]')).toHaveLength(2)
      expect(panel('members').find('[data-test="follow-label"]').exists()).toBe(false)
    })

    it('下まで来たら続きを読んで足す', async () => {
      fetchMembers
        .mockResolvedValueOnce(page([owner, hanako], 'next'))
        .mockResolvedValueOnce(page([jiro]))
      const { wrapper } = await open()

      await readMore(wrapper)

      expect(fetchMembers).toHaveBeenLastCalledWith(5, 'next')
      expect(usernames()).toEqual(['@suzu', '@hanako', '@jiro'])
    })

    it('読み込めなければ「読み込みに失敗しました」で、もう一度読める', async () => {
      fetchMembers.mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', '失敗'))
      await open()
      expect(panel('members').text()).toContain(LOAD_FAILED)
      const reload = panel('members')
        .findAll('button')
        .find((button) => button.text() === 'もう一度読み込む')!

      await reload.trigger('click')
      await flushPromises()

      expect(usernames()).toEqual(['@suzu', '@hanako', '@jiro'])
    })
  })

  describe('開くたびに読む・古い返事', () => {
    it('開くたびにはじめから読む', async () => {
      fetchMembers
        .mockResolvedValueOnce(page([owner, hanako]))
        .mockResolvedValueOnce(page([owner, jiro]))
      await open()

      await selectTab('edit')
      await selectTab('members')

      expect(fetchMembers.mock.calls).toEqual([
        [5, null],
        [5, null],
      ])
      expect(usernames()).toEqual(['@suzu', '@jiro'])
    })

    it('承認した人は「メンバー」に出る', async () => {
      fetchGroup.mockResolvedValue(group({ joinPolicy: 'approval', myStatus: 'owner' }))
      fetchMembers.mockResolvedValueOnce(page([owner])).mockResolvedValue(page([owner, hanako]))
      vi.mocked(groupsApi.fetchJoinRequests).mockResolvedValue({
        items: [joinRequest()],
        nextCursor: null,
      })
      vi.mocked(groupsApi.approveRequest).mockResolvedValue(hanako)
      await open()
      expect(usernames()).toEqual(['@suzu'])

      await selectTab('requests')
      await click('[data-test="approve"]')
      await selectTab('members')

      expect(usernames()).toEqual(['@suzu', '@hanako'])
    })

    it.each(['成功', 'GROUP_NOT_FOUND'] as const)(
      'タブを速く替えたとき、前に開いたときの返事（%s）は使わない',
      async (result) => {
        const late = deferred<Members>()
        fetchMembers.mockReturnValueOnce(late.promise).mockResolvedValue(page([owner, jiro]))
        await open()
        await selectTab('edit')
        await selectTab('members')

        if (result === '成功') late.resolve(page([owner, hanako]))
        else late.reject(gone())
        await flushPromises()

        expect(usernames()).toEqual(['@suzu', '@jiro'])
        expect(body().text()).not.toContain(NOT_FOUND)
      },
    )

    it.each(['はじめ', '続き'] as const)(
      '別のグループへ移ったあとの、前の%sの GROUP_NOT_FOUND は使わない',
      async (when) => {
        const late = deferred<Members>()
        if (when === 'はじめ') fetchMembers.mockReturnValueOnce(late.promise)
        else {
          fetchMembers
            .mockResolvedValueOnce(page([owner, hanako], 'next'))
            .mockReturnValueOnce(late.promise)
        }
        const { wrapper, router } = await open()
        if (when === '続き') await readMore(wrapper)
        fetchGroup.mockResolvedValue(group({ id: 8, myStatus: 'owner' }))
        fetchMembers.mockResolvedValue(page([owner, saburo]))
        await router.push('/groups/8/settings?tab=members')
        await flushPromises()

        late.reject(gone())
        await flushPromises()

        expect(body().text()).not.toContain(NOT_FOUND)
        expect(usernames()).toEqual(['@suzu', '@saburo'])
      },
    )

    it.each(['はじめ', '続き'] as const)(
      '%sの読み込みが GROUP_NOT_FOUND なら「見つかりません」で、タブも名前も残さない',
      async (when) => {
        if (when === 'はじめ') fetchMembers.mockRejectedValue(gone())
        else
          fetchMembers
            .mockResolvedValueOnce(page([owner, hanako], 'next'))
            .mockRejectedValue(gone())

        const { wrapper } = await open()
        // 続きの場合は、先に名前が出ている
        expect(body().text().includes('花子')).toBe(when === '続き')
        if (when === '続き') await readMore(wrapper)

        expect(body().text()).toContain(NOT_FOUND)
        expect(body().text()).not.toContain('花子')
        expect(body().text()).not.toContain('鈴木')
        expect(body().text()).not.toContain(LOAD_FAILED)
        expect(tabIds()).toEqual([])
      },
    )
  })

  describe('外すときの確認', () => {
    it('キャンセルして閉じていく確認の「外す」を押しても送らない', async () => {
      await open()
      await pressRemove('hanako')
      const closingButton = confirmButton()
      await cancelButton().trigger('click')
      await closingButton.trigger('click')
      await flushPromises()
      expect(removeGroupMember).not.toHaveBeenCalled()
      expect(usernames()).toEqual(['@suzu', '@hanako', '@jiro'])
      expect(openConfirms()).toHaveLength(0)
    })

    it('「〇〇さんをグループから外しますか？」。「外す」を押すまで送らない', async () => {
      await open()

      await pressRemove('hanako')

      expect(confirmMessage()).toBe('花子さんをグループから外しますか？')
      expect(confirmButton().text()).toBe('外す')
      expect(confirmButton().classes()).toContain('bg-error')
      expect(cancelButton().text()).toBe('キャンセル')
      expect(removeGroupMember).not.toHaveBeenCalled()
    })

    it('表示名は文字のまま出す', async () => {
      const bold = member({ user: user({ displayName: '<b>花子</b>' }) })
      fetchMembers.mockResolvedValue(page([owner, bold]))
      await open()

      await pressRemove('hanako')

      expect(confirmMessage()).toBe('<b>花子</b>さんをグループから外しますか？')
      expect(openConfirms()[0]!.find('b').exists()).toBe(false)
    })

    it.each(['キャンセル', 'Esc'] as const)(
      '%s で閉じたら何も送らず、その「外す」へ戻る',
      async (how) => {
        const { snackbar } = await open()
        await pressRemove('hanako')

        await dismiss(how === 'Esc' ? 'Esc' : '「戻る」')

        expect(openConfirms()).toHaveLength(0)
        expect(removeGroupMember).not.toHaveBeenCalled()
        expect(usernames()).toEqual(['@suzu', '@hanako', '@jiro'])
        expect(snackbar.message).toBe('')
        await vi.waitFor(() => expect(document.activeElement).toBe(removeButton('hanako').element))
      },
    )
  })

  describe('外した返事', () => {
    it.each(['成功', 'USER_NOT_FOUND'] as const)(
      '外す返事が%sで、開き直しの読込中なら再読込し、古い行を戻さない',
      async (result) => {
        const response = deferred<void>()
        removeGroupMember.mockReturnValueOnce(response.promise)
        await open()
        await remove('hanako')
        await selectTab('edit')
        const stale = deferred<Members>()
        fetchMembers.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(page([owner, jiro]))
        await selectTab('members')
        expect(fetchMembers).toHaveBeenCalledTimes(2)
        if (result === '成功') response.resolve()
        else response.reject(userGone())
        await flushPromises()
        expect(fetchMembers).toHaveBeenCalledTimes(3)
        expect(usernames()).toEqual(['@suzu', '@jiro'])
        stale.resolve(page([owner, hanako, jiro]))
        await flushPromises()
        expect(usernames()).toEqual(['@suzu', '@jiro'])
      },
    )

    it('「〇〇さんをグループから外しました」。行を消し、フォーカスはタブの中身へ', async () => {
      const { snackbar } = await open()

      await remove('hanako')

      expect(removeGroupMember).toHaveBeenCalledExactlyOnceWith(5, 'hanako')
      expect(snackbar.message).toBe(REMOVED)
      expect(openConfirms()).toHaveLength(0)
      expect(usernames()).toEqual(['@suzu', '@jiro'])
      await vi.waitFor(() => {
        const active = document.activeElement!
        expect(panel('members').element.contains(active)).toBe(true)
        expect(active.getAttribute('data-test')).not.toBe('remove-member')
      })
    })

    it('もう抜けていたら「〇〇さんは、もうメンバーではありません」で行を消す', async () => {
      removeGroupMember.mockRejectedValue(userGone())
      const { snackbar } = await open()

      await remove('hanako')

      expect(snackbar.message).toBe(ALREADY_GONE)
      expect(body().text()).not.toContain('このアカウントは存在しません')
      expect(openConfirms()).toHaveLength(0)
      expect(usernames()).toEqual(['@suzu', '@jiro'])
      await vi.waitFor(() =>
        expect(panel('members').element.contains(document.activeElement)).toBe(true),
      )
    })

    it('グループがなくなっていたら、文言を出さずに「このグループは見つかりません」', async () => {
      removeGroupMember.mockRejectedValue(gone())
      const { snackbar } = await open()

      await remove('hanako')

      expect(body().text()).toContain(NOT_FOUND)
      expect(body().text()).not.toContain('花子')
      expect(tabIds()).toEqual([])
      expect(openConfirms()).toHaveLength(0)
      expect(snackbar.message).toBe('')
    })

    it.each([
      { status: 409, code: 'USER_CHANGED', message: '別の人です', shown: '別の人です' },
      {
        status: null,
        code: 'NETWORK_ERROR',
        message: NETWORK_ERROR_MESSAGE,
        shown: NETWORK_ERROR_MESSAGE,
      },
      { status: 500, code: 'INTERNAL_ERROR', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      { status: 503, code: 'UNKNOWN', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      {
        status: 422,
        code: 'CANNOT_REMOVE_OWNER',
        message: '管理者は外せません',
        shown: '管理者は外せません',
      },
    ])(
      '$status $code は確認を閉じ、画面の下に「$shown」。行は残す',
      async ({ status, code, message, shown }) => {
        removeGroupMember.mockRejectedValue(new ApiError(status, code, message))
        const { snackbar } = await open()

        await remove('hanako')

        expect(openConfirms()).toHaveLength(0)
        expect(snackbar.message).toBe(shown)
        expect(usernames()).toEqual(['@suzu', '@hanako', '@jiro'])
        expect(removeButton('hanako').attributes('disabled')).toBeUndefined()
        expect(removeGroupMember).toHaveBeenCalledTimes(1)
        expect(fetchGroup).toHaveBeenCalledTimes(1)
        await vi.waitFor(() => expect(document.activeElement).toBe(removeButton('hanako').element))
      },
    )

    it.each([
      ['成功', null],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
    ] as const)(
      '返事（%s）を待つ間にほかの所へ移っていたら、フォーカスを動かさない',
      async (_name, failure) => {
        const reply = deferred<void>()
        removeGroupMember.mockReturnValue(reply.promise)
        await open()
        await remove('hanako')
        const other = removeButton('jiro').element
        other.focus()
        expect(document.activeElement).toBe(other)

        if (failure) reply.reject(failure)
        else reply.resolve()
        await flushPromises()

        expect(openConfirms()).toHaveLength(0)
        expect(document.activeElement).toBe(other)
      },
    )

    it('送っている間は確認のボタンを押せない。続けて押しても1回', async () => {
      removeGroupMember.mockReturnValue(new Promise(() => {}))
      await open()
      await pressRemove('hanako')

      const button = confirmButton().element
      button.click()
      button.click()
      await flushPromises()

      expect(removeGroupMember).toHaveBeenCalledTimes(1)
      expect(confirmButton().attributes('disabled')).toBeDefined()
      expect(usernames()).toEqual(['@suzu', '@hanako', '@jiro'])
    })

    it('別の人を続けて外せる。確認は、そのとき選んだ人のもの1つだけ', async () => {
      const { snackbar } = await open()
      await remove('hanako')

      await pressRemove('jiro')
      expect(confirmMessage()).toBe('次郎さんをグループから外しますか？')
      await accept()

      expect(removeGroupMember.mock.calls).toEqual([
        [5, 'hanako'],
        [5, 'jiro'],
      ])
      expect(snackbar.message).toBe('次郎さんをグループから外しました')
      expect(usernames()).toEqual(['@suzu'])
    })

    it('消して0件になり、続きがあれば読む', async () => {
      fetchMembers.mockResolvedValueOnce(page([hanako], 'next')).mockResolvedValueOnce(page([jiro]))
      await open()

      await remove('hanako')

      expect(fetchMembers).toHaveBeenLastCalledWith(5, 'next')
      expect(usernames()).toEqual(['@jiro'])
    })

    it('続きを読んでいる間に行を消しても、消した行は戻らない', async () => {
      const more = deferred<Members>()
      fetchMembers
        .mockResolvedValueOnce(page([owner, hanako], 'next'))
        .mockReturnValueOnce(more.promise)
      const { wrapper } = await open()
      await readMore(wrapper)

      await remove('hanako')
      more.resolve(page([jiro]))
      await flushPromises()

      expect(usernames()).toEqual(['@suzu', '@jiro'])
    })
  })

  describe('確認を開いたまま別のグループの設定へ移ったとき', () => {
    it('確認は閉じて、だれも外さない', async () => {
      const { router } = await open()
      await pressRemove('hanako')
      expect(confirmMessage()).toBe('花子さんをグループから外しますか？')
      fetchGroup.mockResolvedValue(group({ id: 8, myStatus: 'owner' }))
      fetchMembers.mockResolvedValue(page([owner, saburo]))

      await router.push('/groups/8/settings?tab=members')
      await flushPromises()

      expect(openConfirms()).toHaveLength(0)
      expect(removeGroupMember).not.toHaveBeenCalled()
      expect(usernames()).toEqual(['@suzu', '@saburo'])
    })
  })

  describe('返事の前にほかのグループや画面へ移ったとき', () => {
    const outcomes = [
      ['成功', null],
      ['USER_NOT_FOUND', userGone()],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
      ['GROUP_NOT_FOUND', gone()],
    ] as const

    async function sending() {
      const reply = deferred<void>()
      removeGroupMember.mockReturnValue(reply.promise)
      const mounted = await open()
      await remove('hanako')
      expect(removeGroupMember).toHaveBeenCalledTimes(1)
      const settle = async (failure: ApiError | null) => {
        if (failure) reply.reject(failure)
        else reply.resolve()
        await flushPromises()
      }
      return { ...mounted, settle }
    }

    it.each(outcomes)(
      '別のグループ：前の %s の返事は使わず、文言も出さない',
      async (_name, failure) => {
        const { router, snackbar, settle } = await sending()
        // 花子さんは、移った先のグループにもいる
        fetchGroup.mockResolvedValue(group({ id: 8, myStatus: 'owner' }))
        fetchMembers.mockResolvedValue(page([owner, hanako, saburo]))
        await router.push('/groups/8/settings?tab=members')
        await flushPromises()

        await settle(failure)

        expect(openConfirms()).toHaveLength(0)
        expect(usernames()).toEqual(['@suzu', '@hanako', '@saburo'])
        expect(removeButton('hanako').attributes('disabled')).toBeUndefined()
        expect(body().text()).not.toContain(NOT_FOUND)
        expect(snackbar.message).toBe('')
      },
    )

    it.each([
      ['成功', null, ['@suzu', '@jiro']],
      ['USER_NOT_FOUND', userGone(), ['@suzu', '@jiro']],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗'), ['@suzu', '@hanako', '@jiro']],
    ] as const)(
      '別のタブ：%s のあと「メンバー」へ戻ると、読み直した一覧を出す。送り直さない',
      async (_name, failure, server) => {
        const { router, settle } = await sending()
        await router.replace('/groups/5/settings?tab=edit')
        await flushPromises()
        fetchMembers.mockResolvedValue(
          page([owner, hanako, jiro].filter((item) => server.join().includes(item.user.username))),
        )

        await settle(failure)
        await selectTab('members')

        expect(fetchMembers).toHaveBeenCalledTimes(2)
        expect(fetchMembers).toHaveBeenLastCalledWith(5, null)
        expect(usernames()).toEqual(server)
        expect(openConfirms()).toHaveLength(0)
        expect(body().text()).not.toContain(NOT_FOUND)
        expect(removeGroupMember).toHaveBeenCalledTimes(1)
      },
    )

    // 「基本情報」へ移って、名前の欄にいるところから
    async function sendingThenEditTab() {
      const mounted = await sending()
      await mounted.router.replace('/groups/5/settings?tab=edit')
      await flushPromises()
      const box = nameBox().element
      box.focus()
      expect(document.activeElement).toBe(box)
      return { ...mounted, box }
    }

    it.each([
      ['成功', null, REMOVED],
      ['USER_NOT_FOUND', userGone(), ALREADY_GONE],
      ['USER_CHANGED', new ApiError(409, 'USER_CHANGED', '別の人です'), '別の人です'],
      [
        '通信の失敗',
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
        NETWORK_ERROR_MESSAGE,
      ],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗'), SAVE_FAILED_MESSAGE],
    ] as const)(
      '別のタブ：%s の返事でも結果を伝える。タブとフォーカスは動かさない',
      async (_name, failure, shown) => {
        const { router, snackbar, settle, box } = await sendingThenEditTab()

        await settle(failure)

        expect(snackbar.message).toBe(shown)
        expect(openConfirms()).toHaveLength(0)
        expect(router.currentRoute.value.query.tab).toBe('edit')
        expect(selectedTabIds()).toEqual([tabId('edit')])
        expect(document.activeElement).toBe(box)
      },
    )

    it('別のタブ：GROUP_NOT_FOUND なら「見つかりません」で、前のグループの名前を残さない', async () => {
      const { snackbar, settle } = await sendingThenEditTab()

      await settle(gone())

      expect(body().text()).toContain(NOT_FOUND)
      expect(body().text()).not.toContain(mine.name)
      expect(body().text()).not.toContain('花子')
      expect(tabIds()).toEqual([])
      expect(openConfirms()).toHaveLength(0)
      expect(snackbar.message).toBe('')
    })

    it.each(outcomes)('ほかの画面：%s の返事では文言を出さない', async (_name, failure) => {
      const { router, snackbar, settle } = await sending()
      await startMove(router)
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))

      await settle(failure)

      expect(snackbar.message).toBe('')
      expect(router.currentRoute.value.path).toBe('/no-such-page')
    })
  })
})
