import { DOMWrapper, flushPromises, type VueWrapper } from '@vue/test-utils'
import { expect, vi } from 'vitest'

import type { GroupOption } from '@/features/groups/groupsApi'

export const openGroup: GroupOption = { id: 5, name: 'SF 読書会', joinPolicy: 'open' }
export const approvalGroup: GroupOption = { id: 8, name: '秘密の読書会', joinPolicy: 'approval' }

// 返事の順番をテストから決める。時間やタイマーの長さには頼らない。
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

// 利用者が見る選択肢から選ぶ。部品の内部の変数は読まない。
export function placeCombobox(wrapper: Pick<VueWrapper, 'findAll'>) {
  const found = wrapper
    .findAll('[role="combobox"]')
    .find(
      (item) =>
        item.attributes('aria-label') === '出す場所' ||
        item.element.closest('.v-select')?.textContent?.includes('出す場所'),
    )
  if (!found) throw new Error('出す場所の combobox がありません')
  return found
}

export async function choosePlace(wrapper: Pick<VueWrapper, 'findAll'>, name: string) {
  await placeCombobox(wrapper).trigger('mousedown')
  await flushPromises()
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((item) =>
    item.textContent?.includes(name),
  )
  if (!option) throw new Error(`出す場所の選択肢がありません: ${name}`)
  option.click()
  await flushPromises()
}

// いま開いている確認のダイアログ。閉じたあとも中身が残ることがあるので、開いているものだけを数える
export const openConfirms = () =>
  new DOMWrapper(document.body)
    .findAll('[role="dialog"][aria-label="確認"]')
    .filter((dialog) => dialog.classes().includes('v-overlay--active'))

export function theConfirm() {
  const dialogs = openConfirms()
  expect(dialogs, '確認が1つだけ出ていること').toHaveLength(1)
  return dialogs[0]!
}

// 確認の「投稿する」は開いてすぐは押せない（400ms）。押せるようになってから返す
export async function enabledConfirmButton() {
  const button = theConfirm().get<HTMLButtonElement>('[data-test="confirm"]')
  await vi.waitFor(() => expect(button.element.disabled).toBe(false), { timeout: 5000 })
  return button
}

// Vuetify は、Esc を受ける順番と、外を押したあとの閉じる処理を setTimeout で後に回す
const nextTask = () => new Promise((resolve) => setTimeout(resolve))

// 利用者の3通りのやめ方。「戻る」・Esc・外（暗い所）を押す
export const DISMISSALS = {
  '「戻る」': async (dialog: ReturnType<typeof theConfirm>) => {
    await dialog.get('[data-test="cancel"]').trigger('click')
  },
  Esc: async () => {
    await nextTask()
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
  },
  外を押す: async (dialog: ReturnType<typeof theConfirm>) => {
    await nextTask()
    const scrim = dialog.get('.v-overlay__scrim').element
    scrim.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    scrim.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  },
}

export async function dismiss(how: keyof typeof DISMISSALS) {
  await DISMISSALS[how](theConfirm())
  await nextTask()
  await flushPromises()
}
