// グループの設定の「基本情報」：名前・説明・参加方法を変える（#114 の 3）。
// 画面（/groups/5/settings?tab=edit）を開いて、出るもの・URL・API の呼び出しで確かめる
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { dismiss, openConfirms } from '../../posts/__tests__/postPlaceHelpers'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, nextMillisecond } from '../../../shared/__tests__/mountScreen'
import * as groupsApi from '../groupsApi'
import { group, joinRequest } from './fixtures'
import {
  accept,
  cancel,
  cancelButton,
  confirmButton,
  confirmMessage,
  deferred,
  descriptionBox,
  DISCARD,
  expectFocusKept,
  nameBox,
  NOT_FOUND,
  openSettings,
  panel,
  pressSave,
  radio,
  saveButton,
  selectedTabIds,
  selectTab,
  startMove,
  submitForm,
  tabId,
  tabIds,
} from './settingsHelpers'

vi.mock('@/features/follows/followApi')
vi.mock('../groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../groupsApi')>()),
  fetchGroup: vi.fn<typeof groupsApi.fetchGroup>(),
  fetchJoinRequests: vi.fn<typeof groupsApi.fetchJoinRequests>(),
  fetchGroupMembers: vi.fn<typeof groupsApi.fetchGroupMembers>(),
  updateGroup: vi.fn<(id: number, patch: object) => Promise<groupsApi.Group>>(),
}))

const fetchGroup = vi.mocked(groupsApi.fetchGroup)
const fetchRequests = vi.mocked(groupsApi.fetchJoinRequests)
const updateGroup = vi.mocked(groupsApi.updateGroup)

const SAVED = '保存しました'
const TO_APPROVAL =
  '参加方法を「承認制」に変えますか？ これまでの投稿もメンバーだけが見られるようになります。リポストは消え、メンバーでない人のイベントの申し込みは取り消しになり、本人に通知します'
const TO_OPEN =
  '参加方法を「誰でも入れる」に変えますか？ これまでの投稿も、ログインしている全員が見られるようになります。承認待ちの人は、全員メンバーになります'

const before = group({ description: '1行目\n2行目', joinPolicy: 'open', myStatus: 'owner' })
let current = before // サーバーにある今のグループ

function use(values: Partial<groupsApi.Group> = {}) {
  current = { ...before, ...values }
}

async function open(values: Partial<groupsApi.Group> = {}, path = '/groups/5/settings?tab=edit') {
  use(values)
  return openSettings(path)
}

const under = (element: Element) => element.closest('.v-input')!.textContent
const notSent = () => expect(updateGroup).not.toHaveBeenCalled()
const noConfirm = () => expect(openConfirms()).toHaveLength(0)
// 「押せない」：使えなくする（fieldset ごとでもよい）か、読むだけにする
const locked = (element: Element) =>
  element.matches(':disabled') ||
  element.hasAttribute('readonly') ||
  element.getAttribute('aria-disabled') === 'true'
const disabled = () => saveButton().attributes('disabled') !== undefined

describe('グループの設定の「基本情報」（#114・実装①）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    use()
    fetchGroup.mockImplementation(async (id) =>
      id === 8 ? group({ id: 8, name: '次のグループ', myStatus: 'owner' }) : current,
    )
    fetchRequests.mockResolvedValue({ items: [joinRequest()], nextCursor: null })
    vi.mocked(groupsApi.fetchGroupMembers).mockResolvedValue({ items: [], nextCursor: null })
    updateGroup.mockImplementation(async (_id, patch) => {
      current = { ...current, ...(patch as Partial<groupsApi.Group>) }
      return current
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('出すもの', () => {
    it.each(['open', 'approval'] as const)('はじめの値は今のグループ（%s）', async (joinPolicy) => {
      await open({ joinPolicy })

      expect(nameBox().element.value).toBe('SF 読書会')
      expect(descriptionBox().element.value).toBe('1行目\n2行目')
      expect(radio(joinPolicy).element.checked).toBe(true)
      for (const text of [
        'グループ名',
        '説明',
        '誰でも入れる',
        'ボタンを押すだけで入れます',
        '承認制',
        'あなたが承認した人だけが入れます',
      ]) {
        expect(panel('edit').text()).toContain(text)
      }
      expect(saveButton().text()).toBe('保存する')
    })

    it('残りの文字数を出し、打つと変わる', async () => {
      await open()
      const rest = (field: string) => panel('edit').get(`[data-test="${field}-remaining"]`).text()
      expect(rest('name')).toBe('残り 44')
      expect(rest('description')).toBe('残り 493')

      await nameBox().setValue('🍎SF')
      await descriptionBox().setValue('説明')

      expect(rest('name')).toBe('残り 47')
      expect(rest('description')).toBe('残り 498')
    })

    it('説明がないグループは空の欄。HTML の名前は文字のまま入る', async () => {
      await open({ name: '<b>太字</b>', description: null })

      expect(nameBox().element.value).toBe('<b>太字</b>')
      expect(descriptionBox().element.value).toBe('')
      expect(panel('edit').find('b').exists()).toBe(false)
      expect(disabled()).toBe(true)
    })
  })

  describe('「保存する」を押せるとき・送る値', () => {
    it.each([
      ['名前', () => nameBox().setValue('新しい名前'), () => nameBox().setValue('SF 読書会')],
      [
        '説明',
        () => descriptionBox().setValue('新しい説明'),
        () => descriptionBox().setValue('1行目\n2行目'),
      ],
      ['参加方法', () => radio('approval').setValue(), () => radio('open').setValue()],
    ])('%sを変えると押せて、元に戻すと押せない', async (_name, change, back) => {
      await open()
      expect(disabled()).toBe(true)

      await change()
      expect(disabled()).toBe(false)
      await back()

      expect(disabled()).toBe(true)
    })

    it('前後の空白だけの違いでは押せない', async () => {
      await open()

      await nameBox().setValue('　SF 読書会 ')
      await descriptionBox().setValue('\n1行目\n2行目 ')

      expect(disabled()).toBe(true)
    })

    it.each([
      ['名前だけ', '　新しい名前 ', '1行目\n2行目', { name: '新しい名前' }],
      ['説明だけ', 'SF 読書会', '新しい説明', { description: '新しい説明' }],
      ['説明を空にする', 'SF 読書会', ' \n ', { description: null }],
      ['名前と説明', '新しい名前', '', { name: '新しい名前', description: null }],
    ])('%s：確認を出さず、変えた項目だけを送る', async (_name, name, description, patch) => {
      await open()

      await nameBox().setValue(name)
      await descriptionBox().setValue(description)
      await pressSave()

      noConfirm()
      expect(updateGroup.mock.calls).toStrictEqual([[5, patch]])
    })
  })

  describe('参加方法を変えるときの確認', () => {
    it('キャンセルして閉じていく確認の「変更する」を押しても送らない', async () => {
      await open()
      await radio('approval').setValue()
      await pressSave()
      const closingButton = confirmButton()
      await cancelButton().trigger('click')
      await closingButton.trigger('click')
      await flushPromises()
      notSent()
      expect(radio('approval').element.checked).toBe(true)
      noConfirm()
    })

    const directions = [
      { from: 'open', to: 'approval', message: TO_APPROVAL },
      { from: 'approval', to: 'open', message: TO_OPEN },
    ] as const

    it.each(directions)(
      '$from → $to：確認の文を出し、「変更する」を押すまで送らない',
      async ({ from, to, message }) => {
        await open({ joinPolicy: from })
        await radio(to).setValue()

        await pressSave()

        expect(confirmMessage()).toBe(message)
        expect(confirmButton().text()).toBe('変更する')
        expect(confirmButton().classes()).toContain('bg-error')
        expect(cancelButton().text()).toBe('キャンセル')
        notSent()
        await accept()
        expect(updateGroup.mock.calls).toStrictEqual([[5, { joinPolicy: to }]])
        noConfirm()
      },
    )

    it('名前も変えていれば、確認のあとで一緒に送る', async () => {
      await open()
      await nameBox().setValue('新しい名前')
      await radio('approval').setValue()

      await pressSave()
      notSent()
      await accept()

      expect(updateGroup.mock.calls).toStrictEqual([
        [5, { name: '新しい名前', joinPolicy: 'approval' }],
      ])
    })

    it('参加方法を選び直して元に戻したら、確認を出さず、参加方法も送らない', async () => {
      await open()
      await nameBox().setValue('新しい名前')
      await radio('approval').setValue()
      await radio('open').setValue()

      await pressSave()

      noConfirm()
      expect(updateGroup.mock.calls).toStrictEqual([[5, { name: '新しい名前' }]])
    })

    it.each([
      ['名前が空', '　', '', 'name', 'グループ名を入力してください'],
      ['名前が51文字', 'あ'.repeat(51), '', 'name', 'グループ名は50文字以内で入力してください'],
      [
        '説明が501文字',
        'SF',
        'あ'.repeat(501),
        'description',
        '説明は500文字以内で入力してください',
      ],
    ] as const)(
      '%sなら、確認も出さず送らず、欄の下に理由を出して移る',
      async (_name, name, description, field, message) => {
        await open()
        await nameBox().setValue(name)
        await descriptionBox().setValue(description)
        await radio('approval').setValue()

        await pressSave()

        noConfirm()
        notSent()
        const box = () => (field === 'name' ? nameBox() : descriptionBox()).element
        expect(under(box())).toContain(message)
        await vi.waitFor(() => expect(document.activeElement).toBe(box()))
      },
    )

    it.each(['キャンセル', 'Esc'] as const)(
      '%s で閉じたら何も送らず、「保存する」へ戻り、選んだ参加方法は残る',
      async (how) => {
        await open()
        await radio('approval').setValue()
        await pressSave()
        expect(confirmMessage()).toBe(TO_APPROVAL)

        await dismiss(how === 'Esc' ? 'Esc' : '「戻る」')

        noConfirm()
        notSent()
        expect(radio('approval').element.checked).toBe(true)
        await vi.waitFor(() => expect(document.activeElement).toBe(saveButton().element))
        await pressSave()
        expect(confirmMessage()).toBe(TO_APPROVAL)
        notSent()
      },
    )

    it('Enter で送っても確認を通る。確認の間にもう一度送っても、送らない', async () => {
      await open()
      await radio('approval').setValue()

      await submitForm()
      await submitForm()

      expect(confirmMessage()).toBe(TO_APPROVAL) // 確認は1つだけ
      notSent()
      await accept()
      expect(updateGroup).toHaveBeenCalledTimes(1)
    })

    it('「変更する」を続けて押しても、送るのは1回', async () => {
      updateGroup.mockReturnValue(new Promise(() => {}))
      await open()
      await radio('approval').setValue()
      await pressSave()

      const button = confirmButton().element
      button.click()
      button.click()
      await flushPromises()

      expect(updateGroup).toHaveBeenCalledTimes(1)
    })

    it('届かなかったあとの送り直しでも、もう一度確認を通る', async () => {
      updateGroup.mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
      await open()
      await radio('approval').setValue()
      await pressSave()
      await accept()
      expect(panel('edit').text()).toContain(NETWORK_ERROR_MESSAGE)

      await submitForm()

      expect(updateGroup).toHaveBeenCalledTimes(1)
      expect(confirmMessage()).toBe(TO_APPROVAL)
      await accept()
      expect(updateGroup).toHaveBeenCalledTimes(2)
    })
  })

  describe('確認を開いたまま別のグループの設定へ移ったとき', () => {
    it('確認は閉じて、何も送らない', async () => {
      const { router } = await open()
      await radio('approval').setValue()
      await pressSave()
      expect(confirmMessage()).toBe(TO_APPROVAL)

      await router.push('/groups/8/settings?tab=edit')
      await flushPromises()

      noConfirm()
      notSent()
      expect(nameBox().element.value).toBe('次のグループ')
    })
  })

  describe('保存できたとき', () => {
    it('「保存しました」。欄と画面のグループを返事の値にする', async () => {
      updateGroup.mockImplementation(async () => {
        current = { ...current, name: 'サーバーがそろえた名前', description: null }
        return current
      })
      const { snackbar, router } = await open()
      await nameBox().setValue('打った名前')

      await pressSave()

      expect(snackbar.message).toBe(SAVED)
      expect(nameBox().element.value).toBe('サーバーがそろえた名前')
      expect(descriptionBox().element.value).toBe('')
      expect(disabled()).toBe(true)
      expect(router.currentRoute.value.query.tab).toBe('edit')
      // 次に比べる相手は、返事のグループ
      await nameBox().setValue('打った名前')
      expect(disabled()).toBe(false)
      await nameBox().setValue('サーバーがそろえた名前')
      expect(disabled()).toBe(true)
    })

    it('誰でも入れる → 承認制：「承認待ち」のタブが出て、開いているのは「基本情報」のまま', async () => {
      const { router } = await open({}, '/groups/5/settings')
      await radio('approval').setValue()

      await pressSave()
      await accept()

      expect(tabIds()).toEqual([tabId('requests'), tabId('edit'), tabId('members')])
      expect(selectedTabIds()).toEqual([tabId('edit')])
      expect(router.currentRoute.value.query.tab).toBe('edit')
      await selectTab('requests')
      expect(fetchRequests).toHaveBeenCalledWith(5, null)
      expect(panel('requests').text()).toContain('花子')
    })

    it('承認制 → 誰でも入れる：「承認待ち」のタブが消えて、開いているのは「基本情報」のまま', async () => {
      const { router } = await open({ joinPolicy: 'approval' })
      await radio('open').setValue()

      await pressSave()
      await accept()

      expect(tabIds()).toEqual([tabId('edit'), tabId('members')])
      expect(selectedTabIds()).toEqual([tabId('edit')])
      expect(router.currentRoute.value.query.tab).toBe('edit')
    })
  })

  describe('保存できなかったとき', () => {
    it.each([
      ['name', 'グループ名に使えない文字が含まれています', 'input[name="name"]'],
      ['description', '説明は500文字以内で入力してください', 'textarea[name="description"]'],
      ['joinPolicy', '参加方法を選んでください', 'input[name="joinPolicy"]'],
    ])(
      '422（%s）は確認を閉じ、欄の下に理由を出して、その欄へ移る',
      async (field, message, selector) => {
        updateGroup.mockRejectedValue(
          new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', {
            [field]: message,
          }),
        )
        const { snackbar } = await open()
        await nameBox().setValue('新しい名前')
        await radio('approval').setValue()

        await pressSave()
        await accept()

        noConfirm()
        expect(snackbar.message).toBe('') // 「基本情報」を開いているときは、欄の下だけ
        const element = () => panel('edit').get(selector).element
        const block =
          field === 'joinPolicy'
            ? element().closest('.v-radio-group')!
            : element().closest('.v-input')!
        expect(block.textContent).toContain(message)
        await vi.waitFor(() => expect(document.activeElement?.getAttribute('name')).toBe(field))
        expect(nameBox().element.value).toBe('新しい名前')
        expect(radio('approval').element.checked).toBe(true)
      },
    )

    it('GROUP_NOT_FOUND は「このグループは見つかりません」。離れるときに聞かない', async () => {
      updateGroup.mockRejectedValue(new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND))
      const { router, snackbar } = await open()
      await nameBox().setValue('新しい名前')

      await pressSave()

      expect(body().text()).toContain(NOT_FOUND)
      expect(tabIds()).toEqual([])
      expect(body().find('input[name="name"]').exists()).toBe(false)
      expect(snackbar.message).toBe('')
      await startMove(router)
      noConfirm()
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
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
    ])(
      '$status $code は入力を残し、欄の上に「$shown」。もう一度押せる',
      async ({ status, code, message, shown }) => {
        updateGroup.mockRejectedValue(new ApiError(status, code, message))
        const { snackbar } = await open()
        await nameBox().setValue('新しい名前')

        await pressSave()

        const alert = panel('edit').get('.v-alert')
        expect(alert.text()).toContain(shown)
        expect(
          alert.element.compareDocumentPosition(nameBox().element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        expect(body().text()).not.toContain('中の失敗')
        expect(snackbar.message).toBe('') // 「基本情報」を開いているときは、欄の上だけ
        expect(nameBox().element.value).toBe('新しい名前')
        expect(disabled()).toBe(false)
        expect(fetchGroup).toHaveBeenCalledTimes(1)
        await pressSave()
        expect(updateGroup.mock.calls).toStrictEqual([
          [5, { name: '新しい名前' }],
          [5, { name: '新しい名前' }],
        ])
      },
    )
  })

  describe('送っている間', () => {
    const allLocked = () => {
      expect(locked(nameBox().element)).toBe(true)
      expect(locked(descriptionBox().element)).toBe(true)
      expect(locked(radio('open').element)).toBe(true)
      expect(locked(radio('approval').element)).toBe(true)
      expect(disabled()).toBe(true)
    }

    it('欄もボタンも押せない。続けて送っても1回', async () => {
      updateGroup.mockReturnValue(new Promise(() => {}))
      await open()
      await nameBox().setValue('新しい名前')
      const form = panel('edit').get('form').element as HTMLFormElement

      form.dispatchEvent(new Event('submit', { cancelable: true }))
      form.dispatchEvent(new Event('submit', { cancelable: true }))
      await flushPromises()

      allLocked()
      await submitForm()
      expect(updateGroup).toHaveBeenCalledTimes(1)
    })

    it('確認のあとで送っている間も、欄もボタンも押せない', async () => {
      updateGroup.mockReturnValue(new Promise(() => {}))
      await open()
      await radio('approval').setValue()
      await pressSave()

      await accept()

      expect(updateGroup).toHaveBeenCalledTimes(1)
      allLocked()
    })
  })

  describe('返事の前にほかの画面やグループへ移ったとき', () => {
    const outcomes = [
      ['成功', null],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
      ['404', new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)],
      [
        '422',
        new ApiError(422, 'VALIDATION_ERROR', '確認してください', {
          name: 'グループ名を入力してください',
        }),
      ],
    ] as const

    async function sending() {
      const reply = deferred<groupsApi.Group>()
      updateGroup.mockReturnValue(reply.promise)
      const mounted = await open()
      await nameBox().setValue('新しい名前')
      await pressSave()
      expect(updateGroup).toHaveBeenCalledTimes(1)
      const settle = async (failure: ApiError | null) => {
        if (failure) reply.reject(failure)
        else reply.resolve({ ...before, name: '新しい名前' })
        await flushPromises()
      }
      return { ...mounted, settle }
    }

    it.each(outcomes)('ほかの画面：%s の返事では文言を出さない', async (_name, failure) => {
      const { router, snackbar, settle } = await sending()
      await startMove(router)
      // 書きかけのままなので聞かれたら、移る
      if (openConfirms().length > 0) await accept()
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))

      await settle(failure)

      expect(snackbar.message).toBe('')
      expect(router.currentRoute.value.path).toBe('/no-such-page')
    })

    it.each(outcomes)(
      '別のグループの設定：前の %s の返事は使わず、文言も出さない',
      async (_name, failure) => {
        const { router, snackbar, settle } = await sending()
        await router.push('/groups/8/settings?tab=edit')
        await flushPromises()

        await settle(failure)

        expect(snackbar.message).toBe('')
        expect(body().text()).not.toContain(NOT_FOUND)
        expect(nameBox().element.value).toBe('次のグループ')
        expect(panel('edit').text()).not.toContain('グループ名を入力してください')
        expect(panel('edit').text()).not.toContain(SAVE_FAILED_MESSAGE)
        expect(disabled()).toBe(true)
      },
    )
  })

  describe('返事を待つ間に、同じ設定の別のタブへ移ったとき', () => {
    // 名前を保存して送ったまま「メンバー」へ移り、そのタブにいるところから
    async function sendingThenMembers() {
      const reply = deferred<groupsApi.Group>()
      updateGroup.mockReturnValue(reply.promise)
      const mounted = await open()
      await nameBox().setValue('新しい名前')
      await pressSave()
      expect(updateGroup).toHaveBeenCalledTimes(1)
      await selectTab('members')
      const tab = body().get<HTMLElement>(`#${tabId('members')}`).element
      tab.focus()
      expect(document.activeElement).toBe(tab)
      expect(mounted.snackbar.message).toBe('')

      const settle = async (failure: ApiError | null) => {
        if (failure) reply.reject(failure)
        else reply.resolve({ ...before, name: 'サーバーがそろえた名前' })
        await flushPromises()
      }
      // タブもフォーカスも、移った先のまま
      const stayed = () => {
        expect(mounted.router.currentRoute.value.query.tab).toBe('members')
        expect(selectedTabIds()).toEqual([tabId('members')])
        expectFocusKept(tab)
      }
      return { ...mounted, settle, stayed }
    }

    it('成功：「保存しました」。「基本情報」へ戻ると、欄は返事の値で、「保存する」は押せない', async () => {
      const { snackbar, settle, stayed } = await sendingThenMembers()

      await settle(null)

      expect(snackbar.message).toBe(SAVED)
      stayed()
      await selectTab('edit')
      expect(nameBox().element.value).toBe('サーバーがそろえた名前')
      expect(disabled()).toBe(true)
    })

    it('承認制 → 誰でも入れる：開いていた「承認待ち」がなくなるので、「基本情報」へ置きかえて移る', async () => {
      const reply = deferred<groupsApi.Group>()
      updateGroup.mockReturnValue(reply.promise)
      use({ joinPolicy: 'approval' })
      const { router, snackbar } = await openSettings('/no-such-page')
      await router.push('/groups/5/settings?tab=edit')
      await flushPromises()
      nextMillisecond() // このあと欄を触れるように
      await radio('open').setValue()
      await pressSave()
      await accept()
      expect(updateGroup).toHaveBeenCalledTimes(1)
      // 送っている間は確認が開いていてもよいので、URL でタブを替える
      await router.replace('/groups/5/settings?tab=requests')
      await flushPromises()
      expect(selectedTabIds()).toEqual([tabId('requests')])

      reply.resolve({ ...before, joinPolicy: 'open' })
      await flushPromises()

      expect(snackbar.message).toBe(SAVED)
      noConfirm()
      expect(tabIds()).toEqual([tabId('edit'), tabId('members')])
      expect(selectedTabIds()).toEqual([tabId('edit')])
      expect(router.currentRoute.value.query.tab).toBe('edit')
      expect(radio('open').element.checked).toBe(true)
      expect(disabled()).toBe(true)
      router.back() // 置きかえなので、設定の前の画面へ戻る
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
    })

    it('422：画面の下に error.message。「基本情報」へ戻ると、入力と欄の下の理由が残る', async () => {
      const reason = 'グループ名に使えない文字が含まれています'
      const { snackbar, settle, stayed } = await sendingThenMembers()

      await settle(
        new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', { name: reason }),
      )

      expect(snackbar.message).toBe('入力内容を確認してください')
      stayed()
      await selectTab('edit')
      expect(nameBox().element.value).toBe('新しい名前')
      expect(under(nameBox().element)).toContain(reason)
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
    ])(
      '$status $code は画面の下にも「$shown」。戻ると、入力と欄の上の文が残る',
      async ({ status, code, message, shown }) => {
        const { snackbar, settle, stayed } = await sendingThenMembers()

        await settle(new ApiError(status, code, message))

        expect(snackbar.message).toBe(shown)
        stayed()
        await selectTab('edit')
        expect(panel('edit').get('.v-alert').text()).toContain(shown)
        expect(body().text()).not.toContain('中の失敗')
        expect(nameBox().element.value).toBe('新しい名前')
        expect(disabled()).toBe(false)
      },
    )

    it('GROUP_NOT_FOUND は「このグループは見つかりません」。前の名前を残さず、画面の下には出さない', async () => {
      const { snackbar, settle } = await sendingThenMembers()

      await settle(new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND))

      expect(body().text()).toContain(NOT_FOUND)
      expect(body().text()).not.toContain(before.name)
      expect(body().find('input[name="name"]').exists()).toBe(false)
      expect(tabIds()).toEqual([])
      noConfirm()
      expect(snackbar.message).toBe('')
    })

    it('返事の前に「基本情報」へ戻っていたら、失敗の文は欄の上だけ', async () => {
      const { snackbar, settle } = await sendingThenMembers()
      await selectTab('edit')

      await settle(new ApiError(500, 'INTERNAL_ERROR', '中の失敗'))

      expect(panel('edit').get('.v-alert').text()).toContain(SAVE_FAILED_MESSAGE)
      expect(snackbar.message).toBe('')
    })
  })

  describe('書きかけのまま離れるとき', () => {
    it.each(['保存成功', '404'] as const)(
      '破棄確認の間に%sが届いたら、確認なしで行こうとした画面へ進む',
      async (result) => {
        const held = deferred<groupsApi.Group>()
        updateGroup.mockReturnValueOnce(held.promise)
        const { router } = await open()
        await nameBox().setValue('保存する名前')
        await pressSave()
        await startMove(router)
        expect(confirmMessage()).toBe(DISCARD)
        if (result === '保存成功') held.resolve({ ...current, name: '保存する名前' })
        else held.reject(new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND))
        await flushPromises()
        await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
        noConfirm()
        expect(updateGroup).toHaveBeenCalledTimes(1)
      },
    )

    it('前後の空白だけを変えて離れるときは、破棄確認を出さない', async () => {
      const { router } = await open()
      await nameBox().setValue(`  ${current.name}  `)
      await startMove(router)
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
      noConfirm()
      notSent()
    })

    it.each([
      ['名前', () => nameBox().setValue('新しい名前')],
      ['説明', () => descriptionBox().setValue('新しい説明')],
      ['参加方法', () => radio('approval').setValue()],
    ])('%sを変えていたら聞く。「キャンセル」で残り、「破棄する」で移る', async (_name, change) => {
      const { router } = await open()
      await change()

      await startMove(router)
      expect(confirmMessage()).toBe(DISCARD)
      await cancel()
      expect(router.currentRoute.value.path).toBe('/groups/5/settings')

      await startMove(router)
      expect(confirmButton().text()).toBe('破棄する')
      await accept()
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
      notSent()
    })

    it('別のタブにいるときに離れても、「基本情報」の書きかけがあれば聞く', async () => {
      const { router } = await open()
      await nameBox().setValue('新しい名前')
      await selectTab('members')

      await startMove(router)

      expect(confirmMessage()).toBe(DISCARD)
      expect(router.currentRoute.value.path).toBe('/groups/5/settings')
    })

    it.each(['変えていない', '元に戻した', '保存できた'] as const)(
      '%sときは聞かない',
      async (state) => {
        const { router } = await open()
        if (state !== '変えていない') await nameBox().setValue('新しい名前')
        if (state === '元に戻した') await nameBox().setValue('SF 読書会')
        if (state === '保存できた') await pressSave()

        await startMove(router)

        noConfirm()
        await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
      },
    )

    it.each(['ログアウト', '期限切れ'] as const)('%sでは聞かない', async (how) => {
      const { router, pinia } = await open()
      await nameBox().setValue('新しい名前')
      const auth = useAuthStore(pinia)
      if (how === 'ログアウト') auth.user = null
      else auth.expire()

      await startMove(router, '/login')

      noConfirm()
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/login'))
    })

    it('ほかのタブの読み込みでグループが見つからなくなったら、離れるときに聞かない', async () => {
      const { router } = await open({ joinPolicy: 'approval' })
      await nameBox().setValue('新しい名前')
      fetchRequests.mockRejectedValue(new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND))

      await click(`#${tabId('requests')}`)
      expect(body().text()).toContain(NOT_FOUND)
      await startMove(router)

      noConfirm()
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/no-such-page'))
    })
  })
})
