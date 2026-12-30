// グループの設定の「基本情報」のいちばん下：グループの削除（#114 の 5・実装②）。
// 画面を開いて、出るもの・URL・API の呼び出しで確かめる
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { dismiss, openConfirms } from '../../posts/__tests__/postPlaceHelpers'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, nextMillisecond } from '../../../shared/__tests__/mountScreen'
import * as groupsApi from '../groupsApi'
import '../GroupsPage.vue' // 移った先を先に読んでおく（読み込み待ちで「移らない」に見えないように）
import { group } from './fixtures'
import {
  accept,
  cancelButton,
  confirmButton,
  confirmMessage,
  deferred,
  deleteButton,
  descriptionBox,
  expectFocusKept,
  nameBox,
  NOT_FOUND,
  openSettings,
  panel,
  pressSave,
  type Router,
  saveButton,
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
  fetchJoinedGroups: vi.fn<typeof groupsApi.fetchJoinedGroups>(),
  updateGroup: vi.fn<(id: number, patch: object) => Promise<groupsApi.Group>>(),
  deleteGroup: vi.fn<(id: number) => Promise<void>>(),
}))

const fetchGroup = vi.mocked(groupsApi.fetchGroup)
const updateGroup = vi.mocked(groupsApi.updateGroup)
const deleteGroup = vi.mocked(groupsApi.deleteGroup)

const DELETED = 'グループを削除しました'
const message = (name: string) =>
  `『${name}』を削除しますか？ 中の投稿とイベントもすべて消えます。元には戻せません。メンバーと、イベントに申し込んでいる人に通知します`

const before = group({ joinPolicy: 'open', myStatus: 'owner' })
const path = (router: { currentRoute: { value: { path: string } } }) =>
  router.currentRoute.value.path

async function open(values: Partial<groupsApi.Group> = {}) {
  fetchGroup.mockImplementation(async (id) =>
    id === 8 ? group({ id: 8, name: '次のグループ', myStatus: 'owner' }) : { ...before, ...values },
  )
  return openSettings('/groups/5/settings?tab=edit')
}

async function pressDelete() {
  await deleteButton().trigger('click')
  await flushPromises()
}

async function remove() {
  await pressDelete()
  await accept()
}

const gone = () => new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)

// 「このグループは見つかりません」になっていて、離れるときに聞かない
async function notFound({ router, snackbar }: Awaited<ReturnType<typeof open>>) {
  expect(body().text()).toContain(NOT_FOUND)
  expect(tabIds()).toEqual([])
  expect(openConfirms()).toHaveLength(0)
  expect(snackbar.message).not.toBe(DELETED)
  await startMove(router)
  expect(openConfirms()).toHaveLength(0) // 書きかけがあっても聞かない
  await vi.waitFor(() => expect(path(router)).toBe('/no-such-page'))
}

describe('グループの削除（#114・実装②）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(groupsApi.fetchJoinedGroups).mockResolvedValue({ items: [], nextCursor: null })
    vi.mocked(groupsApi.fetchGroupMembers).mockResolvedValue({ items: [], nextCursor: null })
    vi.mocked(groupsApi.fetchJoinRequests).mockResolvedValue({ items: [], nextCursor: null })
    updateGroup.mockImplementation(async (_id, patch) => ({
      ...before,
      ...(patch as Partial<groupsApi.Group>),
    }))
    deleteGroup.mockResolvedValue()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('出すものと確認', () => {
    it('キャンセルして閉じていく確認の「削除する」を押しても送らない', async () => {
      await open()
      await pressDelete()
      const closingButton = confirmButton()
      await cancelButton().trigger('click')
      await closingButton.trigger('click')
      await flushPromises()
      expect(deleteGroup).not.toHaveBeenCalled()
      expect(openConfirms()).toHaveLength(0)
      expect(deleteButton().attributes('disabled')).toBeUndefined()
    })

    it('「基本情報」のいちばん下に、見出しと赤い枠の「グループを削除する」', async () => {
      await open()

      const button = deleteButton()
      expect(button.text()).toBe('グループを削除する')
      expect(button.classes()).toContain('v-btn--variant-outlined')
      expect(button.classes()).toContain('text-error')
      const headings = panel('edit')
        .findAll('h2, h3, h4')
        .filter((heading) => heading.text() === 'グループの削除')
      expect(headings).toHaveLength(1)
      expect(
        saveButton().element.compareDocumentPosition(headings[0]!.element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        headings[0]!.element.compareDocumentPosition(button.element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('書きかけを残したまま押しても、保存はせず、削除の確認だけを出す', async () => {
      await open()
      await nameBox().setValue('書きかけの名前')

      await pressDelete()

      expect(updateGroup).not.toHaveBeenCalled()
      expect(deleteGroup).not.toHaveBeenCalled()
      expect(confirmMessage()).toBe(message('SF 読書会'))
      expect(confirmButton().text()).toBe('削除する')
      expect(confirmButton().classes()).toContain('bg-error')
      expect(cancelButton().text()).toBe('キャンセル')
    })

    it('名前は文字のまま出す', async () => {
      await open({ name: '<b>太字</b>の会' })

      await pressDelete()

      expect(confirmMessage()).toBe(message('<b>太字</b>の会'))
      expect(openConfirms()[0]!.find('b').exists()).toBe(false)
    })

    it('名前を保存したあとは、新しい保存してある名前で聞く', async () => {
      await open()
      await nameBox().setValue('新しい名前')
      await pressSave()

      await pressDelete()

      expect(confirmMessage()).toBe(message('新しい名前'))
    })

    it.each(['キャンセル', 'Esc'] as const)('%s では何も送らない', async (how) => {
      const { router, snackbar } = await open()
      await pressDelete()

      await dismiss(how === 'Esc' ? 'Esc' : '「戻る」')

      expect(openConfirms()).toHaveLength(0)
      expect(deleteGroup).not.toHaveBeenCalled()
      expect(path(router)).toBe('/groups/5/settings')
      expect(snackbar.message).toBe('')
    })
  })

  describe('確認を開いたまま別のグループの設定へ移ったとき', () => {
    it('確認は閉じて、どのグループも消さない', async () => {
      const { router } = await open()
      await pressDelete()
      expect(confirmMessage()).toBe(message('SF 読書会'))

      await router.push('/groups/8/settings?tab=edit')
      await flushPromises()

      expect(openConfirms()).toHaveLength(0)
      expect(deleteGroup).not.toHaveBeenCalled()
      expect(nameBox().element.value).toBe('次のグループ')
    })
  })

  describe('削除できたとき', () => {
    it.each(['削除成功', '404'] as const)(
      '破棄確認の間に%sが届いたら、参加中の一覧でなく行こうとした画面へ進む',
      async (result) => {
        const held = deferred<void>()
        deleteGroup.mockReturnValueOnce(held.promise)
        const { router } = await open()
        await nameBox().setValue('書きかけ')
        await remove()
        await startMove(router)
        expect(
          openConfirms().some((dialog) => dialog.text().includes('編集内容を破棄しますか？')),
        ).toBe(true)
        if (result === '削除成功') held.resolve()
        else held.reject(gone())
        await flushPromises()
        await vi.waitFor(() => expect(path(router)).toBe('/no-such-page'))
        expect(openConfirms()).toHaveLength(0)
        expect(deleteGroup).toHaveBeenCalledTimes(1)
        expect(updateGroup).not.toHaveBeenCalled()
      },
    )

    it.each([false, true])(
      '「グループを削除しました」。参加中の一覧へ移り、書きかけ=%s でも聞かない',
      async (dirty) => {
        const { router, snackbar } = await open()
        if (dirty) await nameBox().setValue('書きかけの名前')

        await remove()

        expect(deleteGroup).toHaveBeenCalledExactlyOnceWith(5)
        expect(snackbar.message).toBe(DELETED)
        await vi.waitFor(() => expect(path(router)).toBe('/groups'))
        expect(router.currentRoute.value.query).toEqual({ tab: 'joined' })
        expect(openConfirms()).toHaveLength(0)
        expect(updateGroup).not.toHaveBeenCalled()
      },
    )

    it('置きかえて移る（「戻る」で消えた設定の画面に来ない）', async () => {
      fetchGroup.mockResolvedValue(before)
      const { router } = await openSettings('/no-such-page')
      await router.push('/groups/5/settings?tab=edit')
      await flushPromises()

      await remove()
      await vi.waitFor(() => expect(path(router)).toBe('/groups'))
      router.back()

      await vi.waitFor(() => expect(path(router)).toBe('/no-such-page'))
    })
  })

  describe('削除できなかったとき', () => {
    it('もう消えていたら「このグループは見つかりません」', async () => {
      deleteGroup.mockRejectedValue(gone())
      const mounted = await open()
      await nameBox().setValue('書きかけの名前')

      await remove()

      expect(mounted.snackbar.message).toBe('')
      await notFound(mounted)
    })

    it('返事が届かなかったあとに押し直して、消えていたら「このグループは見つかりません」', async () => {
      deleteGroup
        .mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
        .mockRejectedValueOnce(gone())
      const mounted = await open()
      await remove()
      expect(mounted.snackbar.message).toBe(NETWORK_ERROR_MESSAGE)

      await remove()

      expect(deleteGroup).toHaveBeenCalledTimes(2)
      await notFound(mounted)
    })

    it.each([
      { status: 409, code: 'USER_CHANGED', text: '別の人です', shown: '別の人です' },
      {
        status: null,
        code: 'NETWORK_ERROR',
        text: NETWORK_ERROR_MESSAGE,
        shown: NETWORK_ERROR_MESSAGE,
      },
      { status: 500, code: 'INTERNAL_ERROR', text: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      { status: 503, code: 'UNKNOWN', text: '中の失敗', shown: SAVE_FAILED_MESSAGE },
    ])(
      '$status $code は確認を閉じ、画面の下に「$shown」。画面はそのまま',
      async ({ status, code, text, shown }) => {
        deleteGroup.mockRejectedValue(new ApiError(status, code, text))
        const { router, snackbar } = await open()
        await descriptionBox().setValue('書きかけの説明')

        await remove()

        expect(openConfirms()).toHaveLength(0)
        expect(snackbar.message).toBe(shown)
        expect(path(router)).toBe('/groups/5/settings')
        expect(selectedTabIds()).toEqual([tabId('edit')])
        expect(descriptionBox().element.value).toBe('書きかけの説明')
        expect(deleteButton().attributes('disabled')).toBeUndefined()
        expect(saveButton().attributes('disabled')).toBeUndefined()
        expect(fetchGroup).toHaveBeenCalledTimes(1)
        expect(deleteGroup).toHaveBeenCalledTimes(1)
      },
    )
  })

  describe('送っている間', () => {
    it('「削除する」を続けて押しても1回。確認も「削除する」も押せない', async () => {
      deleteGroup.mockReturnValue(new Promise(() => {}))
      await open()
      await pressDelete()

      const button = confirmButton().element
      button.click()
      button.click()
      await flushPromises()

      expect(deleteGroup).toHaveBeenCalledTimes(1)
      expect(confirmButton().attributes('disabled')).toBeDefined()
    })

    it('削除を送っている間は、保存できない', async () => {
      deleteGroup.mockReturnValue(new Promise(() => {}))
      await open()
      await nameBox().setValue('新しい名前')

      await remove()

      expect(saveButton().attributes('disabled')).toBeDefined()
      // ブラウザと同じく、押せないボタンからは送られない
      saveButton().element.click()
      await flushPromises()
      expect(updateGroup).not.toHaveBeenCalled()
    })

    it('保存を送っている間は、削除できない', async () => {
      updateGroup.mockReturnValue(new Promise(() => {}))
      await open()
      await nameBox().setValue('新しい名前')

      await pressSave()

      expect(updateGroup).toHaveBeenCalledTimes(1)
      expect(deleteButton().attributes('disabled')).toBeDefined()
      await pressDelete()
      expect(openConfirms()).toHaveLength(0)
      expect(deleteGroup).not.toHaveBeenCalled()
    })
  })

  describe('返事を待つ間に、同じ設定の別のタブへ移ったとき', () => {
    // 削除を送ったまま「メンバー」へ移る。確認が開いているので、URL でタブを替える
    async function sendingThenMembers(router: Router) {
      const reply = deferred<void>()
      deleteGroup.mockReturnValue(reply.promise)
      await remove()
      expect(deleteGroup).toHaveBeenCalledTimes(1)
      await router.replace('/groups/5/settings?tab=members')
      await flushPromises()
      expect(selectedTabIds()).toEqual([tabId('members')])
      const tab = body().get<HTMLElement>(`#${tabId('members')}`).element
      tab.focus()
      expect(document.activeElement).toBe(tab)

      const settle = async (failure: ApiError | null) => {
        if (failure) reply.reject(failure)
        else reply.resolve()
        await flushPromises()
      }
      return { tab, settle }
    }

    it('成功：「グループを削除しました」で、参加中の一覧へ置きかえて移る', async () => {
      fetchGroup.mockResolvedValue(before)
      const { router, snackbar } = await openSettings('/no-such-page')
      await router.push('/groups/5/settings?tab=edit')
      await flushPromises()
      nextMillisecond() // このあと欄に打てるように
      await descriptionBox().setValue('書きかけの説明')
      const { settle } = await sendingThenMembers(router)

      await settle(null)

      expect(snackbar.message).toBe(DELETED)
      await vi.waitFor(() => expect(path(router)).toBe('/groups'))
      expect(router.currentRoute.value.query).toEqual({ tab: 'joined' })
      expect(openConfirms()).toHaveLength(0) // 書きかけがあっても聞かない
      router.back()
      await vi.waitFor(() => expect(path(router)).toBe('/no-such-page'))
    })

    it('GROUP_NOT_FOUND は「このグループは見つかりません」。名前もタブも残らない', async () => {
      const mounted = await open()
      await descriptionBox().setValue('書きかけの説明')
      const { settle } = await sendingThenMembers(mounted.router)

      await settle(gone())

      expect(body().text()).not.toContain(before.name)
      expect(mounted.snackbar.message).toBe('')
      await notFound(mounted)
    })

    it.each([
      { status: 409, code: 'USER_CHANGED', text: '別の人です', shown: '別の人です' },
      {
        status: null,
        code: 'NETWORK_ERROR',
        text: NETWORK_ERROR_MESSAGE,
        shown: NETWORK_ERROR_MESSAGE,
      },
      { status: 500, code: 'INTERNAL_ERROR', text: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      { status: 503, code: 'UNKNOWN', text: '中の失敗', shown: SAVE_FAILED_MESSAGE },
    ])(
      '$status $code は画面の下に「$shown」。タブもフォーカスも動かさない',
      async ({ status, code, text, shown }) => {
        const mounted = await open()
        await descriptionBox().setValue('書きかけの説明')
        const { tab, settle } = await sendingThenMembers(mounted.router)

        await settle(new ApiError(status, code, text))

        expect(openConfirms()).toHaveLength(0)
        expect(mounted.snackbar.message).toBe(shown)
        expect(mounted.router.currentRoute.value.query.tab).toBe('members')
        expect(selectedTabIds()).toEqual([tabId('members')])
        expectFocusKept(tab)
        await selectTab('edit')
        expect(descriptionBox().element.value).toBe('書きかけの説明')
        expect(deleteButton().attributes('disabled')).toBeUndefined()
        expect(deleteGroup).toHaveBeenCalledTimes(1)
      },
    )
  })

  describe('返事の前にほかの画面やグループへ移ったとき', () => {
    const outcomes = [
      ['成功', null],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
      ['404', new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)],
    ] as const
    // 削除を送ったまま to へ移り、そのあとで返事を届ける
    async function leaveBeforeReply(to: string, failure: ApiError | null) {
      const reply = deferred<void>()
      deleteGroup.mockReturnValue(reply.promise)
      const mounted = await open()
      await remove()
      expect(deleteGroup).toHaveBeenCalledTimes(1)
      await mounted.router.push(to)
      await flushPromises()
      const replace = vi.spyOn(mounted.router, 'replace')
      const push = vi.spyOn(mounted.router, 'push')

      if (failure) reply.reject(failure)
      else reply.resolve()
      await flushPromises()

      expect(mounted.snackbar.message).toBe('')
      expect(openConfirms()).toHaveLength(0)
      expect(replace).not.toHaveBeenCalledWith(expect.objectContaining({ path: '/groups' }))
      expect(replace).not.toHaveBeenCalledWith('/groups?tab=joined')
      expect(push).not.toHaveBeenCalled()
      expect(mounted.router.currentRoute.value.fullPath).toBe(to)
    }

    it.each(outcomes)(
      'ほかの画面へ移ったあとの %s では、/groups へ移らず、文言も出さない',
      async (_name, failure) => {
        await leaveBeforeReply('/no-such-page', failure)

        expect(deleteGroup).toHaveBeenCalledTimes(1)
      },
    )

    it.each(outcomes)(
      '別のグループの設定へ移ったあとの %s では、移らず、そのグループを出したまま',
      async (_name, failure) => {
        await leaveBeforeReply('/groups/8/settings?tab=edit', failure)

        expect(body().text()).not.toContain(NOT_FOUND)
        expect(nameBox().element.value).toBe('次のグループ')
        expect(deleteButton().attributes('disabled')).toBeUndefined()
      },
    )
  })
})
