import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen, nextMillisecond } from '../../../shared/__tests__/mountScreen'
import CreateGroupDialog from '../CreateGroupDialog.vue'
import * as groupsApi from '../groupsApi'
import { group } from './fixtures'

vi.mock('../groupsApi')

const createGroup = vi.mocked(groupsApi.createGroup)

const NETWORK_MESSAGE =
  '通信に失敗しました。グループはできていることがあります。「参加中」を確かめてから、もう一度お試しください'
const DISCARD = '編集内容を破棄しますか？'

const nameBox = () => body().get<HTMLInputElement>('input[name="name"]')
const descriptionBox = () => body().get<HTMLTextAreaElement>('textarea[name="description"]')
const radio = (value: 'open' | 'approval') =>
  body().get<HTMLInputElement>(`input[name="joinPolicy"][value="${value}"]`)
const under = (element: Element) => element.closest('.v-input')!.textContent
const submitButton = () => body().get('[role="dialog"] button[type="submit"]')

async function submit() {
  await body().get('[role="dialog"] form').trigger('submit')
  await flushPromises()
}

// v-model で開け閉めするモーダルを、閉じた状態で出してから開く
async function openDialog() {
  const mounted = await mountPart(CreateGroupDialog, {
    modelValue: false,
    'onUpdate:modelValue': (value: boolean) => void mounted.wrapper.setProps({ modelValue: value }),
  })
  const open = async () => {
    await mounted.wrapper.setProps({ modelValue: true })
    await flushPromises()
  }
  await open()
  const isOpen = () => mounted.wrapper.props('modelValue')
  return { ...mounted, open, isOpen }
}

describe('CreateGroupDialog（M-06 グループを作る）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    createGroup.mockResolvedValue(group({ id: 12, myStatus: 'owner' }))
    vi.mocked(groupsApi.fetchJoinedGroups).mockResolvedValue({ items: [], nextCursor: null })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('名前と説明は空、参加方法は「誰でも入れる」で開き、入り方の説明を付ける', async () => {
    await openDialog()

    const text = body().get('[role="dialog"]').text()
    for (const part of [
      'グループ名',
      '説明',
      '誰でも入れる',
      'ボタンを押すだけで入れます',
      '承認制',
      'あなたが承認した人だけが入れます',
    ]) {
      expect(text).toContain(part)
    }
    expect(nameBox().element.value).toBe('')
    expect(descriptionBox().element.value).toBe('')
    expect(radio('open').element.checked).toBe(true)
    expect(radio('approval').element.checked).toBe(false)
    expect(submitButton().text()).toBe('作る')
  })

  it('それぞれに残りの文字数を出す（絵文字も1文字）', async () => {
    await openDialog()
    const name = () => body().get('[data-test="name-remaining"]').text()
    const description = () => body().get('[data-test="description-remaining"]').text()
    expect(name()).toBe('残り 50')
    expect(description()).toBe('残り 500')

    await nameBox().setValue('🍎SF')
    await descriptionBox().setValue('説明')

    expect(name()).toBe('残り 47')
    expect(description()).toBe('残り 498')
  })

  it.each([
    ['前後の空白は数えない（間の空白は数える）', '　S F ', '\n 説明 \n', '残り 47', '残り 498'],
    ['空白と改行だけなら、何も入れていないのと同じ', ' 　 ', '\n\n　', '残り 50', '残り 500'],
    [
      '上限いっぱいは、後ろに空白があっても超えない',
      `${'あ'.repeat(50)} `,
      `${'い'.repeat(500)}\n`,
      '残り 0',
      '残り 0',
    ],
  ])('残りの文字数は、%s', async (_, name, description, nameRest, descriptionRest) => {
    await openDialog()

    await nameBox().setValue(name)
    await descriptionBox().setValue(description)

    expect(body().get('[data-test="name-remaining"]').text()).toBe(nameRest)
    expect(body().get('[data-test="description-remaining"]').text()).toBe(descriptionRest)
  })

  // 画面を移るとモーダルごとなくなるので、グループの一覧の画面から開いて確かめる
  // 移る先の画面はあとから読み込むので、今の URL だけでは「移ろうとした」ことが分からない。
  // 返事のあとの push の呼び出しも確かめる
  it.each([
    ['ほかの画面へ移ったら、作ったグループへは移らない', '/no-such-page', [], '/no-such-page'],
    ['そのまま待てば、作ったグループへ移る', null, [['/groups/12']], '/groups/12'],
  ])('返事を待つ間に%s', async (_, moveTo, pushes, expected) => {
    let resolve!: (value: groupsApi.Group) => void
    createGroup.mockReturnValue(new Promise((done) => (resolve = done)))
    const { router } = await mountScreen('/groups')
    await click('[data-test="create-group"]')
    nextMillisecond()
    await nameBox().setValue('SF 読書会')
    await submit()
    expect(createGroup).toHaveBeenCalledTimes(1)

    if (moveTo) {
      await router.push(moveTo)
      await flushPromises()
    }
    const push = vi.spyOn(router, 'push')
    resolve(group({ id: 12, myStatus: 'owner' }))
    await flushPromises()

    expect(push.mock.calls).toEqual(pushes)
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe(expected))
  })

  it('説明があるときは、前後の空白を取って送る', async () => {
    await openDialog()

    await nameBox().setValue('　SF 読書会 ')
    await descriptionBox().setValue('\n1行目\n2行目 ')
    await radio('approval').setValue()
    await submit()

    expect(createGroup).toHaveBeenCalledTimes(1)
    expect(createGroup.mock.calls[0]![0]).toStrictEqual({
      name: 'SF 読書会',
      description: '1行目\n2行目',
      joinPolicy: 'approval',
    })
  })

  it('説明が空なら、description を送らない', async () => {
    await openDialog()

    await nameBox().setValue('SF 読書会')
    await submit()

    expect(createGroup.mock.calls[0]![0]).toStrictEqual({
      name: 'SF 読書会',
      joinPolicy: 'open',
    })
  })

  it('できたら閉じて、グループのページへ移る。画面の下の文言は出さない', async () => {
    const { isOpen, router, pinia } = await openDialog()

    await nameBox().setValue('SF 読書会')
    await submit()

    expect(isOpen()).toBe(false)
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/groups/12'))
    expect(useSnackbarStore(pinia).message).toBe('')
  })

  it.each([
    ['名前が空', '', '', 'name', 'グループ名を入力してください'],
    ['名前が空白だけ', ' 　', '', 'name', 'グループ名を入力してください'],
    ['名前が51文字', 'あ'.repeat(51), '', 'name', 'グループ名は50文字以内で入力してください'],
    ['説明が501文字', 'SF', 'あ'.repeat(501), 'description', '説明は500文字以内で入力してください'],
  ] as const)(
    '%sなら送らず、欄の下に文言を出す',
    async (_name, name, description, field, message) => {
      const { isOpen } = await openDialog()

      await nameBox().setValue(name)
      await descriptionBox().setValue(description)
      expect(submitButton().attributes('disabled')).toBeUndefined()
      await submit()

      expect(createGroup).not.toHaveBeenCalled()
      expect(under(field === 'name' ? nameBox().element : descriptionBox().element)).toContain(
        message,
      )
      expect(isOpen()).toBe(true)
    },
  )

  it('サーバーの 422 は欄の下に出し、入力は残す', async () => {
    createGroup.mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '確認してください', {
        name: 'グループ名に使えない文字が含まれています',
        description: '説明は500文字以内で入力してください',
        joinPolicy: '参加方法を選んでください',
      }),
    )
    const { isOpen } = await openDialog()

    await nameBox().setValue('SF 読書会')
    await descriptionBox().setValue('説明')
    await submit()

    expect(under(nameBox().element)).toContain('グループ名に使えない文字が含まれています')
    expect(under(descriptionBox().element)).toContain('説明は500文字以内で入力してください')
    expect(body().get('[role="dialog"]').text()).toContain('参加方法を選んでください')
    expect(nameBox().element.value).toBe('SF 読書会')
    expect(descriptionBox().element.value).toBe('説明')
    expect(isOpen()).toBe(true)
  })

  it.each([
    ['通信の失敗', null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE, NETWORK_MESSAGE],
    ['500', 500, 'INTERNAL_ERROR', '中の失敗', SAVE_FAILED_MESSAGE],
    ['503', 503, 'UNKNOWN', '中の失敗', SAVE_FAILED_MESSAGE],
    ['ほかの断り', 409, 'USER_CHANGED', '別のアカウントです', '別のアカウントです'],
  ] as const)(
    '%sは文言を出し、入力を残して、もう一度押せる',
    async (_name, status, code, serverMessage, shown) => {
      createGroup.mockRejectedValue(new ApiError(status, code, serverMessage))
      const { isOpen, router } = await openDialog()

      await nameBox().setValue('SF 読書会')
      await descriptionBox().setValue('説明')
      await radio('approval').setValue()
      await submit()

      expect(body().get('[role="dialog"]').text()).toContain(shown)
      expect(nameBox().element.value).toBe('SF 読書会')
      expect(descriptionBox().element.value).toBe('説明')
      expect(radio('approval').element.checked).toBe(true)
      expect(isOpen()).toBe(true)
      expect(router.currentRoute.value.path).toBe('/search')
      expect(submitButton().attributes('disabled')).toBeUndefined()

      await submit()
      expect(createGroup).toHaveBeenCalledTimes(2)
    },
  )

  it('続けて押しても1回だけ送り、送っているあいだは押せない', async () => {
    createGroup.mockReturnValue(new Promise(() => {}))
    await openDialog()
    await nameBox().setValue('SF 読書会')

    await submit()
    await submit()

    expect(createGroup).toHaveBeenCalledTimes(1)
    expect(submitButton().attributes('disabled')).toBeDefined()
  })

  it('送っているあいだは閉じない', async () => {
    createGroup.mockReturnValue(new Promise(() => {}))
    const { isOpen } = await openDialog()
    await nameBox().setValue('SF 読書会')
    await submit()

    await click('[data-test="close-create"]')

    expect(isOpen()).toBe(true)
    expect(body().text()).not.toContain(DISCARD)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()

    expect(isOpen()).toBe(true)
    expect(body().text()).not.toContain(DISCARD)
  })

  it('変換中の Enter では送らない（変換を決めるだけ）', async () => {
    await openDialog()
    const press = (isComposing: boolean) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing,
        bubbles: true,
        cancelable: true,
      })
      nameBox().element.dispatchEvent(event)
      return event.defaultPrevented
    }

    expect(press(true)).toBe(true)
    expect(press(false)).toBe(false)
    expect(createGroup).not.toHaveBeenCalled()
  })

  it('何も入れていなければ、確認せずに閉じる', async () => {
    const { isOpen } = await openDialog()

    await click('[data-test="close-create"]')

    expect(isOpen()).toBe(false)
    expect(body().text()).not.toContain(DISCARD)
  })

  it.each([
    ['名前を入れた', async () => nameBox().setValue('SF')],
    ['説明を入れた', async () => descriptionBox().setValue('説明')],
    ['参加方法を変えた', async () => radio('approval').setValue()],
  ])('%sまま閉じるときは確かめる', async (_name, change) => {
    const { isOpen } = await openDialog()
    await change()

    await click('[data-test="close-create"]')

    expect(isOpen()).toBe(true)
    expect(body().text()).toContain(DISCARD)
    expect(body().get('[data-test="confirm"]').text()).toBe('破棄する')

    await click('[data-test="confirm"]')

    expect(isOpen()).toBe(false)
    expect(createGroup).not.toHaveBeenCalled()
  })

  it('Esc で閉じようとしたときも確かめる。「キャンセル」なら入力は残る', async () => {
    const { isOpen } = await openDialog()
    await nameBox().setValue('SF')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()

    expect(isOpen()).toBe(true)
    expect(body().text()).toContain(DISCARD)

    await click('[data-test="cancel"]')

    expect(isOpen()).toBe(true)
    expect(nameBox().element.value).toBe('SF')
  })

  it.each(['discard', 'create'] as const)('開き直すと空（%s のあと）', async (how) => {
    const { open, isOpen } = await openDialog()
    await nameBox().setValue('SF 読書会')
    await descriptionBox().setValue('説明')
    await radio('approval').setValue()
    if (how === 'create') await submit()
    else {
      await click('[data-test="close-create"]')
      await click('[data-test="confirm"]')
    }
    expect(isOpen()).toBe(false)

    await open()

    expect(nameBox().element.value).toBe('')
    expect(descriptionBox().element.value).toBe('')
    expect(radio('open').element.checked).toBe(true)
  })

  it('開き直すと、前の失敗の文言は出さない', async () => {
    createGroup.mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', '中の失敗'))
    const { open } = await openDialog()
    await nameBox().setValue('SF 読書会')
    await submit()
    expect(body().text()).toContain(SAVE_FAILED_MESSAGE)
    await click('[data-test="close-create"]')
    await click('[data-test="confirm"]')

    await open()

    expect(body().text()).not.toContain(SAVE_FAILED_MESSAGE)
  })

  it.each(['close', 'discard'] as const)(
    '閉じたら「グループを作る」のボタンへフォーカスを戻す（%s）',
    async (how) => {
      await mountScreen('/groups')
      const opener = body().get<HTMLElement>('[data-test="create-group"]').element
      opener.focus()
      await click('[data-test="create-group"]')
      nameBox().element.focus()
      if (how === 'discard') await nameBox().setValue('SF')

      await click('[data-test="close-create"]')
      if (how === 'discard') await click('[data-test="confirm"]')

      await vi.waitFor(() => expect(document.activeElement).toBe(opener))
    },
  )
})
