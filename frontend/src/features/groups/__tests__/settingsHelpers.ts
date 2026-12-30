// グループの設定（S-13）の画面のテストで使う手伝い（#114）。
// 画面に出るものだけで確かめる（部品の分け方や、部品の中の変数には頼らない）
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { expect } from 'vitest'

import { useSnackbarStore } from '@/shared/snackbarStore'
import { deferred as hold, theConfirm } from '../../posts/__tests__/postPlaceHelpers'
import { body, click, mountScreen, nextMillisecond } from '../../../shared/__tests__/mountScreen'

export const NOT_FOUND = 'このグループは見つかりません'
export const DISCARD = '編集内容を破棄しますか？'
export const LOAD_FAILED = '読み込みに失敗しました'

export type Tab = 'requests' | 'edit' | 'members'
export type Router = Awaited<ReturnType<typeof mountScreen>>['router']

export async function openSettings(path = '/groups/5/settings') {
  const mounted = await mountScreen(path)
  nextMillisecond() // このあと欄に打てるように
  return { ...mounted, snackbar: useSnackbarStore(mounted.pinia) }
}

// ── タブ ──
export const tabIds = () =>
  body()
    .findAll('[role="tab"]')
    .map((tab) => tab.attributes('id'))

export const selectedTabIds = () =>
  body()
    .findAll('[role="tab"][aria-selected="true"]')
    .map((tab) => tab.attributes('id'))

export const tabId = (tab: Tab) => `group-settings-tab-${tab}`

export const panel = (tab: Tab) => body().get(`#group-settings-panel-${tab}`)

export async function selectTab(tab: Tab) {
  await click(`#${tabId(tab)}`)
  nextMillisecond()
}

// 見えているものだけ（隠してあるタブの中身は数えない）
export const visible = (selector: string) =>
  body()
    .findAll(selector)
    .filter((found) => found.isVisible())

// ── 「基本情報」の欄 ──
export const nameBox = () => panel('edit').get<HTMLInputElement>('input[name="name"]')
export const descriptionBox = () =>
  panel('edit').get<HTMLTextAreaElement>('textarea[name="description"]')
export const radio = (value: 'open' | 'approval') =>
  panel('edit').get<HTMLInputElement>(`input[name="joinPolicy"][value="${value}"]`)
export const saveButton = () => panel('edit').get<HTMLButtonElement>('[data-test="save-group"]')
export const deleteButton = () => panel('edit').get<HTMLButtonElement>('[data-test="delete-group"]')

export async function pressSave() {
  await saveButton().trigger('click')
  await flushPromises()
}

// Enter で送る
export async function submitForm() {
  await panel('edit').get('form').trigger('submit')
  await flushPromises()
}

// ── 確認のダイアログ ──
export const confirmMessage = () => theConfirm().get('.v-card-text').text()
export const confirmButton = () => theConfirm().get<HTMLButtonElement>('[data-test="confirm"]')
export const cancelButton = () => theConfirm().get<HTMLButtonElement>('[data-test="cancel"]')

export async function accept() {
  await confirmButton().trigger('click')
  await flushPromises()
}

export async function cancel() {
  await cancelButton().trigger('click')
  await flushPromises()
}

export const textOf = (element: Element) => new DOMWrapper(element).text()

// フォーカスが動いていない。隠れた欄への focus() は、ブラウザでは効かないが jsdom では効くので、
// 隠れた所へ移った分は数えない（見えている別の所や body へ移っていたら落ちる）
export function expectFocusKept(element: Element) {
  const active = document.activeElement!
  expect(active === element || !new DOMWrapper(active).isVisible()).toBe(true)
}

// ── ほかの画面へ移る ──
// 書きかけがあると、確認に答えるまで push が終わらないので、待たない
export async function startMove(router: Router, path = '/no-such-page') {
  void router.push(path)
  await flushPromises()
}

// 返事の順番をテストから決める。画面がまだ読みに行かなくても、失敗が宙に浮かないようにする
export function deferred<T>() {
  const held = hold<T>()
  held.promise.catch(() => {})
  return held
}
