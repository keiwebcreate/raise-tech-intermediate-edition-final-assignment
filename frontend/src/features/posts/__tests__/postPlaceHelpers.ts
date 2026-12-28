import { flushPromises, type VueWrapper } from '@vue/test-utils'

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
