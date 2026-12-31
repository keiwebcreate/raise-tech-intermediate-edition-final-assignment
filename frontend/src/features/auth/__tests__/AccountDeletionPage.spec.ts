// 退会の画面（S-16・A-05。#122）
// 画面に出るもの・URL・API の呼び出しで確かめる（部品の分け方や、部品の中の変数には頼らない）。
// 3つの一覧と「消えるもの」の data-test は、見出し（h2）・説明・一覧をまとめて持つ囲みに付く
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import App from '@/App.vue'
import * as authApi from '@/features/auth/authApi'
import type { AccountDeletionPreview, Me } from '@/features/auth/authApi'
import { useAuthStore } from '@/features/auth/authStore'
import { installAuthGuard } from '@/features/auth/guard'
import '@/features/auth/LoginPage.vue' // 移った先を先に読んでおく（読み込み待ちで「移らない」に見えないように）
import { fetchUnreadCount } from '@/features/notifications/notificationsApi'
import '@/features/users/ProfileEditPage.vue' // 「キャンセル」で移る先も、先に読んでおく
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { reloadPage } from '@/shared/reload'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { deferred, dismiss, openConfirms, theConfirm } from '../../posts/__tests__/postPlaceHelpers'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, me, mountScreen, nextMillisecond } from '../../../shared/__tests__/mountScreen'

vi.mock('@/features/auth/authApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/auth/authApi')>()),
  fetchCsrfToken: vi.fn<() => Promise<void>>(),
  fetchMe: vi.fn<() => Promise<Me>>(),
  login: vi.fn<() => Promise<Me>>(),
  signup: vi.fn<() => Promise<Me>>(),
  logout: vi.fn<() => Promise<void>>(),
  fetchWithdrawalPreview: vi.fn<() => Promise<AccountDeletionPreview>>(),
  withdraw: vi.fn<(password: string) => Promise<void>>(),
}))
vi.mock('@/features/users/usersApi')
vi.mock('@/features/notifications/notificationsApi')
vi.mock('@/shared/reload')

const PATH = '/settings/account'
const PASSWORD = 'password1'

const TOP = '退会すると、次のことが起きます。元には戻せません。'
const DELETED_DATA =
  '投稿・コメント（付いた返信も）・いいね・リポスト・本棚・フォロー・フォロワー・通知・アイコンと投稿の画像・動画'
const GROUPS_NOTE =
  'グループの中の投稿とイベントも、すべて消えます。メンバーと、イベントに申し込んでいる人に通知します。'
const EVENTS_NOTE = '申し込んでいる人に通知します。'
const CONFIRM = '本当に退会しますか？ 元には戻せません'
const WRONG_PASSWORD = 'パスワードが正しくありません'
const TOO_MANY = 'しばらくしてから再度お試しください'
const USER_CHANGED = '別のアカウントに切り替わっています。ページを読み込み直してください'
const FAILED = '退会に失敗しました。時間をおいて再度お試しください'
const UNREACHED =
  '通信に失敗しました。すでに退会できている場合があります。ページを読み込み直して、ログイン画面が出たら退会できています'
const LOAD_FAILED = '読み込みに失敗しました'
const EXPIRED = 'ログインの有効期限が切れました。もう一度ログインしてください'
const WITHDRAWN = '退会しました'

const unauthenticated = () => new ApiError(401, 'UNAUTHENTICATED', 'ログインしてください')
const networkError = () => new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE)
const serverError = () => new ApiError(500, 'INTERNAL_ERROR', 'サーバーの中の失敗')

// 並びを画面で変えていないかを見るので、id も名前も日時も、わざと順にしない
const groups = [
  { id: 9, name: 'ミステリー部', memberCount: 3 },
  { id: 2, name: 'SF 読書会', memberCount: 12 },
  { id: 5, name: 'あさの会', memberCount: 1 },
]
const hostedEvents = [
  {
    postId: 30,
    title: '『銀河』を語る会',
    startsAt: '2027-01-20T05:00:00Z',
    endsAt: '2027-01-20T07:00:00Z',
    participantCount: 3,
    waitingCount: 1,
  },
  {
    postId: 10,
    title: '朝の読書',
    startsAt: '2027-01-10T05:00:00Z',
    endsAt: '2027-01-10T07:00:00Z',
    participantCount: 5,
    waitingCount: 0,
  },
  {
    postId: 20,
    title: '年越し読書',
    startsAt: '2026-12-31T13:00:00Z',
    endsAt: '2026-12-31T16:00:00Z',
    participantCount: 8,
    waitingCount: 2,
  },
]
const applications = [
  {
    postId: 80,
    title: '古典を読む会',
    startsAt: '2027-01-15T10:00:00Z',
    myRole: 'waiting' as const,
  },
  {
    postId: 40,
    title: '初読みの朝会',
    startsAt: '2026-12-31T15:05:00Z',
    myRole: 'participating' as const,
  },
]

const preview = (values: Partial<AccountDeletionPreview> = {}): AccountDeletionPreview => ({
  groups: [],
  hostedEvents: [],
  applications: [],
  ...values,
})

const fetchPreview = () => vi.mocked(authApi.fetchWithdrawalPreview)
const withdraw = () => vi.mocked(authApi.withdraw)

const passwordInput = () => body().get<HTMLInputElement>('input[name="password"]')
const hasPasswordInput = () => body().find('input[name="password"]').exists()
const withdrawButton = () => body().get<HTMLButtonElement>('[data-test="withdraw"]')
const backButton = () => body().get<HTMLButtonElement>('[data-test="back-to-settings"]')
const reloadButton = () => body().get<HTMLButtonElement>('[data-test="reload-page"]')
const hasReloadButton = () => body().find('[data-test="reload-page"]').exists()
const confirmButton = () => theConfirm().get<HTMLButtonElement>('[data-test="confirm"]')
const cancelButton = () => theConfirm().get<HTMLButtonElement>('[data-test="cancel"]')
// 欄の下の文言は、欄の部品の中に出る
const fieldText = () => passwordInput().element.closest('.v-input')!.textContent
// 欄の上のエラー欄
const alerts = () => body().findAll('.v-alert')
const isBefore = (first: Element, second: Element) =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

const section = (name: string) => body().get(`[data-test="${name}"]`)
const heading = (name: string) => section(name).get('h2').text()
const compact = (text: string) => text.replace(/\s/g, '')
const rows = (name: string) =>
  section(name)
    .findAll('ul > li')
    .map((row) => row.text().replace(/\s+/g, ' '))

const nextTask = () => new Promise((resolve) => setTimeout(resolve))
// 返事のあとの、確認を閉じる・フォーカスを移すまで待つ
async function settle() {
  await flushPromises()
  await nextTask()
  await flushPromises()
}

// 欄の「退会する」（または Enter）で送る
async function pressWithdraw() {
  await body().get('form').trigger('submit')
  await settle()
}

async function ask(password = PASSWORD) {
  await passwordInput().setValue(password)
  await pressWithdraw()
}

async function accept() {
  await confirmButton().trigger('click')
  await settle()
}

async function send(password = PASSWORD) {
  await ask(password)
  await accept()
}

async function open(values: Partial<AccountDeletionPreview> = {}) {
  fetchPreview().mockResolvedValue(preview(values))
  const mounted = await mountScreen(PATH)
  nextMillisecond() // このあと欄に打てるように
  return mounted
}

describe('退会の画面（S-16・#122）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(fetchUnreadCount).mockResolvedValue(0)
    fetchPreview().mockResolvedValue(preview())
    withdraw().mockResolvedValue()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  // 後に登録した方が先に動くので、部品を外してから、上の後片付けをする
  enableAutoUnmount(afterEach)

  // 別のタブで人が替わっていても、だれを退会させるのかが分かる（#143）
  it('パスワードの欄の上に、自分の @ユーザー名の1行を出す', async () => {
    const { pinia } = await open()
    const line = () => body().get('[data-test="account-name"]')

    expect(line().text()).toBe('@taro のアカウントを退会します')
    expect(isBefore(line().element, passwordInput().element)).toBe(true)

    useAuthStore(pinia).user = { ...me, username: 'hanako' }
    await flushPromises()

    expect(line().text()).toBe('@hanako のアカウントを退会します')
  })

  describe('下見の読み込み', () => {
    it('読み込み中は「読み込み中」の骨組みを出し、パスワードの欄はない', async () => {
      fetchPreview().mockReturnValue(new Promise(() => {}))

      await mountScreen(PATH)

      const skeleton = body().get('[aria-label="読み込み中"]')
      expect(skeleton.classes()).toContain('v-skeleton-loader')
      expect(fetchPreview()).toHaveBeenCalledTimes(1)
      expect(hasPasswordInput()).toBe(false)
      expect(body().find('[data-test="withdraw"]').exists()).toBe(false)
    })

    it.each([
      ['通信の失敗', networkError()],
      ['500', serverError()],
      ['502', new ApiError(502, 'UNKNOWN', NETWORK_ERROR_MESSAGE)],
    ])('%sは「読み込みに失敗しました」。パスワードの欄はない', async (_name, failure) => {
      fetchPreview().mockRejectedValue(failure)

      await mountScreen(PATH)

      const reload = body().get('[data-test="reload-preview"]')
      expect(reload.text()).toBe('もう一度読み込む')
      expect(
        body()
          .findAll('[role="alert"]')
          .map((alert) => alert.text()),
      ).toContain(LOAD_FAILED)
      expect(hasPasswordInput()).toBe(false)
      expect(body().find('[data-test="withdraw"]').exists()).toBe(false)
      expect(fetchPreview()).toHaveBeenCalledTimes(1)
    })

    it('USER_CHANGED だけは、サーバーの文を出す', async () => {
      fetchPreview().mockRejectedValue(new ApiError(409, 'USER_CHANGED', USER_CHANGED))

      await mountScreen(PATH)

      expect(
        body()
          .findAll('[role="alert"]')
          .map((alert) => alert.text()),
      ).toContain(USER_CHANGED)
      expect(body().text()).not.toContain(LOAD_FAILED)
      expect(body().find('[data-test="reload-preview"]').exists()).toBe(true)
      expect(hasPasswordInput()).toBe(false)
    })

    it('「もう一度読み込む」で読み直し、読めたら一覧とパスワードの欄を出す', async () => {
      fetchPreview().mockRejectedValueOnce(networkError())
      fetchPreview().mockResolvedValue(preview({ groups }))
      await mountScreen(PATH)

      await body().get('[data-test="reload-preview"]').trigger('click')
      await flushPromises()

      expect(fetchPreview()).toHaveBeenCalledTimes(2)
      expect(rows('deleted-groups')).toHaveLength(3)
      expect(hasPasswordInput()).toBe(true)
      expect(body().text()).not.toContain(LOAD_FAILED)
    })

    it('ログインしている人がいなければ、何も出さず、下見も読まない', async () => {
      const pinia = createPinia()
      const router = createRouter({ history: createMemoryHistory(), routes })
      await router.push(PATH)

      const wrapper = mount(
        defineComponent(() => () => h(RouterView)),
        { global: { plugins: [pinia, router, createAppVuetify()] }, attachTo: document.body },
      )
      await flushPromises()

      expect(router.currentRoute.value.name).toBe('account-deletion')
      expect(wrapper.text()).toBe('')
      expect(body().find('[aria-label="読み込み中"]').exists()).toBe(false)
      expect(hasPasswordInput()).toBe(false)
      expect(fetchPreview()).not.toHaveBeenCalled()
    })
  })

  describe('起きることの一覧', () => {
    it('いちばん上の文と「消えるもの」は、いつも同じ文', async () => {
      await open()

      expect(body().text()).toContain(TOP)
      expect(heading('deleted-data')).toBe('消えるもの')
      expect(section('deleted-data').text()).toContain(DELETED_DATA)
      expect(isBefore(section('deleted-data').element, passwordInput().element)).toBe(true)
    })

    it.each([
      ['deleted-groups', '消えるグループ'],
      ['canceled-events', '中止になるイベント'],
      ['canceled-applications', '取り消しになる申し込み'],
    ])('0件の %s は、見出しと「ありません」だけ（件数も説明も出さない）', async (name, title) => {
      await open()

      expect(heading(name)).toBe(title)
      expect(compact(section(name).text())).toBe(`${title}ありません`)
    })

    it('1件ずつなら「（1件）」を付けて、説明の文を出す', async () => {
      await open({
        groups: groups.slice(0, 1),
        hostedEvents: hostedEvents.slice(0, 1),
        applications: applications.slice(0, 1),
      })

      expect(heading('deleted-groups')).toBe('消えるグループ（1件）')
      expect(section('deleted-groups').text()).toContain(GROUPS_NOTE)
      expect(rows('deleted-groups')).toHaveLength(1)
      expect(heading('canceled-events')).toBe('中止になるイベント（1件）')
      expect(section('canceled-events').text()).toContain(EVENTS_NOTE)
      expect(rows('canceled-events')).toHaveLength(1)
      expect(heading('canceled-applications')).toBe('取り消しになる申し込み（1件）')
      expect(rows('canceled-applications')).toHaveLength(1)
      expect(body().text()).not.toContain('ありません')
    })

    it('消えるグループ：全部を、サーバーの並びのまま、名前とメンバー数で出す', async () => {
      await open({ groups })

      expect(heading('deleted-groups')).toBe('消えるグループ（3件）')
      const shown = rows('deleted-groups')
      expect(shown).toHaveLength(3)
      groups.forEach((group, index) => {
        expect(shown[index]).toContain(group.name)
        expect(shown[index]).toContain(`メンバー ${group.memberCount}人`)
      })
    })

    it('中止になるイベント：題名・日時・人数を、サーバーの並びのまま出す', async () => {
      await open({ hostedEvents })

      expect(heading('canceled-events')).toBe('中止になるイベント（3件）')
      const [first, second, third, ...rest] = rows('canceled-events')
      expect(rest).toEqual([])
      expect(first).toContain('『銀河』を語る会')
      expect(first).toContain('2027年1月20日（水）14:00〜16:00')
      expect(first).toContain('参加 3人・キャンセル待ち 1人')
      expect(second).toContain('朝の読書')
      expect(second).toContain('2027年1月10日（日）14:00〜16:00')
      expect(third).toContain('年越し読書')
      expect(third).toContain('2026年12月31日（木）22:00〜2027年1月1日（金）1:00')
      expect(third).toContain('参加 8人・キャンセル待ち 2人')
    })

    it('キャンセル待ちが0人のイベントは「参加 5人」だけ', async () => {
      await open({ hostedEvents: hostedEvents.slice(1, 2) })

      const [row] = rows('canceled-events')
      expect(row).toContain('参加 5人')
      expect(row).not.toContain('キャンセル待ち')
      expect(row).not.toContain('参加 5人・')
    })

    it('取り消しになる申し込み：題名・開始の日時・自分の状態を出し、説明の文はない', async () => {
      await open({ applications })

      expect(heading('canceled-applications')).toBe('取り消しになる申し込み（2件）')
      const [waiting, participating, ...rest] = rows('canceled-applications')
      expect(rest).toEqual([])
      expect(waiting).toContain('古典を読む会')
      expect(waiting).toContain('2027年1月15日（金）19:00')
      expect(waiting).toContain('キャンセル待ち')
      expect(waiting).not.toContain('参加予定')
      expect(participating).toContain('初読みの朝会')
      expect(participating).toContain('2027年1月1日（金）0:05')
      expect(participating).toContain('参加予定')
      expect(participating).not.toContain('キャンセル待ち')
      expect(section('canceled-applications').text()).not.toContain('〜')

      // 見出しと一覧のほかには、何も書かない
      const others = section('canceled-applications').element.cloneNode(true) as Element
      others.querySelectorAll('h2, ul').forEach((element) => element.remove())
      expect(others.textContent?.trim()).toBe('')
    })

    it('名前と題名は文字のまま出し、リンクにしない', async () => {
      await open({
        groups: [{ id: 1, name: '<b>太字</b>の会', memberCount: 1 }],
        hostedEvents: [{ ...hostedEvents[0]!, title: '<img src=x>の会' }],
        applications: [{ ...applications[0]!, title: '<i>斜体</i>の会' }],
      })

      expect(rows('deleted-groups')[0]).toContain('<b>太字</b>の会')
      expect(rows('canceled-events')[0]).toContain('<img src=x>の会')
      expect(rows('canceled-applications')[0]).toContain('<i>斜体</i>の会')
      expect(section('deleted-groups').find('b').exists()).toBe(false)
      expect(section('canceled-events').find('img').exists()).toBe(false)
      expect(section('canceled-applications').find('i:not(.v-icon)').exists()).toBe(false)
      for (const name of ['deleted-groups', 'canceled-events', 'canceled-applications']) {
        expect(section(name).find('a').exists()).toBe(false)
      }
    })
  })

  describe('パスワードの欄とボタン', () => {
    it('欄は「パスワード」。「退会する」（赤）と「キャンセル」がある', async () => {
      await open()

      expect(passwordInput().attributes('type')).toBe('password')
      expect(passwordInput().attributes('autocomplete')).toBe('current-password')
      expect(passwordInput().attributes('readonly')).toBeUndefined()
      expect(passwordInput().element.closest('.v-input')!.querySelector('label')!.textContent).toBe(
        'パスワード',
      )
      expect(withdrawButton().text()).toBe('退会する')
      expect(withdrawButton().attributes('type')).toBe('submit')
      expect(withdrawButton().classes()).toContain('bg-error')
      expect(backButton().text()).toBe('キャンセル')
      expect(openConfirms()).toHaveLength(0)
    })

    it.each([
      [true, true],
      [false, false],
    ])('変換中=%s の Enter では送らない', async (isComposing, prevented) => {
      await open()
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing,
        bubbles: true,
        cancelable: true,
      })

      passwordInput().element.dispatchEvent(event)

      expect(event.defaultPrevented).toBe(prevented)
    })

    it('空のまま押すと、欄の下に文言を出して欄へ移る。送らず、確認も開かない', async () => {
      await open()
      expect(document.activeElement).not.toBe(passwordInput().element)

      await pressWithdraw()

      expect(fieldText()).toContain(WRONG_PASSWORD)
      expect(document.activeElement).toBe(passwordInput().element)
      expect(openConfirms()).toHaveLength(0)
      expect(withdraw()).not.toHaveBeenCalled()
    })

    it.each(['a', '   '])(
      '%o は長さや種類を画面で確かめず、そのまま確認して送る',
      async (value) => {
        await open()

        await send(value)

        expect(withdraw()).toHaveBeenCalledExactlyOnceWith(value)
      },
    )

    it('確認を出すだけでは送らない。文とボタンは決まったとおり', async () => {
      await open()

      await ask()

      expect(theConfirm().get('.v-card-text').text()).toBe(CONFIRM)
      expect(confirmButton().text()).toBe('退会する')
      expect(confirmButton().classes()).toContain('bg-error')
      expect(cancelButton().text()).toBe('キャンセル')
      expect(withdraw()).not.toHaveBeenCalled()
    })

    it.each(['「戻る」', 'Esc'] as const)(
      '確認を %s（キャンセル・Esc）でやめると、パスワードを残して「退会する」へ戻る',
      async (how) => {
        const { router } = await open()
        await ask()
        expect(document.activeElement).not.toBe(withdrawButton().element)

        await dismiss(how)
        await settle()

        expect(openConfirms()).toHaveLength(0)
        expect(passwordInput().element.value).toBe(PASSWORD)
        expect(document.activeElement).toBe(withdrawButton().element)
        expect(withdraw()).not.toHaveBeenCalled()
        expect(router.currentRoute.value.path).toBe(PATH)
      },
    )
  })

  describe('送っている間と、退会できたとき', () => {
    it('入れたとおりのパスワード（前後の空白も）で、1回だけ送る', async () => {
      await open()

      await send('  pass word1  ')

      expect(withdraw()).toHaveBeenCalledExactlyOnceWith('  pass word1  ')
    })

    it('続けて押しても1回。確認は開いたままで、ボタンは押せず、欄は書き換えられない', async () => {
      withdraw().mockReturnValue(new Promise(() => {}))
      const { router } = await open()
      await ask()

      const button = confirmButton().element
      button.click()
      button.click()
      await settle()
      await pressWithdraw() // 欄の Enter でも、もう送らない

      expect(withdraw()).toHaveBeenCalledTimes(1)
      expect(openConfirms()).toHaveLength(1)
      expect(confirmButton().attributes('disabled')).toBeDefined()
      expect(cancelButton().attributes('disabled')).toBeDefined()
      expect(passwordInput().attributes('readonly')).toBeDefined()
      expect(router.currentRoute.value.path).toBe(PATH)
    })

    it('送っている間は、Esc や外側を押しても確認が閉じない', async () => {
      withdraw().mockReturnValue(new Promise(() => {}))
      await open()
      await send()

      await dismiss('Esc')
      theConfirm()
        .get('.v-overlay__content')
        .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await settle()
      await dismiss('外を押す')

      expect(openConfirms()).toHaveLength(1)
      expect(withdraw()).toHaveBeenCalledTimes(1)
    })

    it('退会できると、/login へ置きかえて移り（redirect なし）、ログイン中の人はいなくなる', async () => {
      const { router, pinia } = await open()
      const replace = vi.spyOn(router, 'replace')
      const push = vi.spyOn(router, 'push')

      await send()

      await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/login'))
      expect(replace).toHaveBeenCalledExactlyOnceWith('/login')
      expect(push).not.toHaveBeenCalled()
      expect(useAuthStore(pinia).user).toBeNull()
      expect(useAuthStore(pinia).withdrawn).toBe(true)
      expect(openConfirms()).toHaveLength(0)
      expect(authApi.fetchMe).not.toHaveBeenCalled()
    })
  })

  describe('退会に失敗したとき', () => {
    it('422 は欄の下に文言を出し、確認を閉じ、欄を空にして、欄へ移る', async () => {
      withdraw().mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '入力に誤りがあります', { password: WRONG_PASSWORD }),
      )
      const { router, pinia } = await open()

      await send()

      expect(fieldText()).toContain(WRONG_PASSWORD)
      expect(passwordInput().element.value).toBe('')
      expect(openConfirms()).toHaveLength(0)
      expect(document.activeElement).toBe(passwordInput().element)
      expect(alerts()).toHaveLength(0)
      expect(hasReloadButton()).toBe(false)
      expect(withdraw()).toHaveBeenCalledTimes(1)
      expect(router.currentRoute.value.path).toBe(PATH)
      expect(useAuthStore(pinia).user).toEqual(me)
    })

    it.each([
      {
        name: '429',
        failure: new ApiError(429, 'TOO_MANY_LOGIN_ATTEMPTS', TOO_MANY),
        shown: TOO_MANY,
      },
      {
        name: '409 USER_CHANGED',
        failure: new ApiError(409, 'USER_CHANGED', USER_CHANGED),
        shown: USER_CHANGED,
      },
      {
        name: '403',
        failure: new ApiError(403, 'CSRF_TOKEN_INVALID', '画面を読み込み直してください'),
        shown: '画面を読み込み直してください',
      },
      { name: '500', failure: serverError(), shown: FAILED },
      {
        name: '503',
        failure: new ApiError(503, 'SERVICE_UNAVAILABLE', 'サーバーの中の失敗'),
        shown: FAILED,
      },
    ])(
      '$name は欄の上に文言を出し、確認を閉じ、欄を空にして「退会する」へ移る',
      async ({ failure, shown }) => {
        withdraw().mockRejectedValue(failure)
        const { router, pinia } = await open()

        await send()

        expect(alerts()).toHaveLength(1)
        expect(alerts()[0]!.text()).toBe(shown)
        expect(isBefore(alerts()[0]!.element, passwordInput().element)).toBe(true)
        expect(passwordInput().element.value).toBe('')
        expect(openConfirms()).toHaveLength(0)
        expect(document.activeElement).toBe(withdrawButton().element)
        expect(hasReloadButton()).toBe(false)
        expect(body().text()).not.toContain('サーバーの中の失敗')
        expect(withdraw()).toHaveBeenCalledTimes(1)
        expect(router.currentRoute.value.path).toBe(PATH)
        expect(useAuthStore(pinia).user).toEqual(me)
      },
    )

    it('401（更新もできない）は文を出さず、戻り先を付けてログイン画面へ置きかえて移る', async () => {
      withdraw().mockRejectedValue(unauthenticated())
      const { router, pinia } = await open()
      const replace = vi.spyOn(router, 'replace')

      await send()

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/login'))
      await settle()
      expect(replace).toHaveBeenCalledExactlyOnceWith({
        path: '/login',
        query: { redirect: PATH },
      })
      expect(router.currentRoute.value.query).toEqual({ redirect: PATH })
      expect(useAuthStore(pinia).sessionExpired).toBe(true)
      expect(body().text()).toContain(EXPIRED)
      expect(body().text()).not.toContain(FAILED)
      expect(body().text()).not.toContain(WITHDRAWN)
      expect(openConfirms()).toHaveLength(0)
      expect(withdraw()).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['通信の失敗（返事がない）', networkError()],
      ['502 UNKNOWN', new ApiError(502, 'UNKNOWN', NETWORK_ERROR_MESSAGE)],
      ['504 UNKNOWN', new ApiError(504, 'UNKNOWN', NETWORK_ERROR_MESSAGE)],
    ])(
      '%s は、欄とボタンを残し、決まった文と「ページを読み込み直す」を出す。自動では送り直さない',
      async (_name, failure) => {
        withdraw().mockRejectedValue(failure)
        const { router, pinia } = await open()

        await send()

        expect(openConfirms()).toHaveLength(0)
        expect(passwordInput().element.value).toBe('')
        expect(passwordInput().attributes('readonly')).toBeUndefined()
        expect(withdrawButton().attributes('disabled')).toBeUndefined()
        expect(backButton().attributes('disabled')).toBeUndefined()

        expect(alerts()).toHaveLength(1)
        const alert = alerts()[0]!
        expect(alert.text()).toContain(UNREACHED)
        expect(isBefore(alert.element, passwordInput().element)).toBe(true)
        expect(reloadButton().text()).toBe('ページを読み込み直す')
        expect(alert.element.contains(reloadButton().element)).toBe(true)
        expect(document.activeElement).toBe(reloadButton().element)

        expect(body().text()).not.toContain(FAILED)
        expect(body().text()).not.toContain(WITHDRAWN)
        expect(useSnackbarStore(pinia).message).toBe('')
        expect(useAuthStore(pinia).user).toEqual(me)
        expect(router.currentRoute.value.path).toBe(PATH)
        expect(reloadPage).not.toHaveBeenCalled()

        await reloadButton().trigger('click')
        await settle()

        expect(reloadPage).toHaveBeenCalledTimes(1)
        expect(withdraw()).toHaveBeenCalledTimes(1)
        expect(fetchPreview()).toHaveBeenCalledTimes(1)
      },
    )

    it('返事が届かなかったあとにもう一度送ると、前の文と「ページを読み込み直す」は消える', async () => {
      const second = deferred<void>()
      withdraw().mockRejectedValueOnce(networkError()).mockReturnValueOnce(second.promise)
      await open()
      await send()
      expect(hasReloadButton()).toBe(true)

      await send('password2')

      expect(withdraw()).toHaveBeenCalledTimes(2)
      expect(withdraw()).toHaveBeenLastCalledWith('password2')
      expect(hasReloadButton()).toBe(false)
      expect(body().text()).not.toContain(UNREACHED)

      second.reject(serverError())
      await settle()

      expect(hasReloadButton()).toBe(false)
      expect(alerts().map((alert) => alert.text())).toEqual([FAILED])
      expect(document.activeElement).toBe(withdrawButton().element)
    })
  })

  describe('画面の「キャンセル」', () => {
    it('設定（S-06）から来たときは、戻る', async () => {
      const { router } = await open()
      router.options.history.state.back = '/settings/profile'
      const back = vi.spyOn(router, 'back').mockImplementation(() => {})
      const replace = vi.spyOn(router, 'replace')

      await backButton().trigger('click')
      await flushPromises()

      expect(back).toHaveBeenCalledTimes(1)
      expect(replace).not.toHaveBeenCalled()
      expect(withdraw()).not.toHaveBeenCalled()
    })

    it.each([null, '/events', '/users/taro'])(
      '前の画面が %s なら、戻らずに /settings/profile へ置きかえる',
      async (previous) => {
        const { router } = await open()
        router.options.history.state.back = previous
        const back = vi.spyOn(router, 'back').mockImplementation(() => {})
        const replace = vi.spyOn(router, 'replace')

        await backButton().trigger('click')
        await flushPromises()

        expect(back).not.toHaveBeenCalled()
        expect(replace).toHaveBeenCalledExactlyOnceWith('/settings/profile')
        await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/settings/profile'))
        expect(withdraw()).not.toHaveBeenCalled()
      },
    )
  })

  // ログイン中の人がいなくなると、App は画面を作り直す。それが起きる形で確かめる
  describe('App ごと開いたとき', () => {
    let removeGuard = () => {}
    afterEach(() => removeGuard())

    // ホーム → 設定 → 退会の順に来た履歴で、退会の画面を開く
    async function openApp() {
      vi.mocked(authApi.fetchMe).mockResolvedValue(me)
      fetchPreview().mockResolvedValue(preview({ groups }))
      const pinia = createPinia()
      const router = createRouter({ history: createMemoryHistory(), routes })
      removeGuard = installAuthGuard(router, pinia)
      await router.push('/')
      await router.push('/settings/profile')
      await router.push(PATH)
      mount(App, {
        global: { plugins: [pinia, router, createAppVuetify()] },
        attachTo: document.body,
      })
      await flushPromises()
      nextMillisecond()
      return { router, auth: useAuthStore(pinia) }
    }

    function expectNoDeletionContent() {
      expect(body().find('[data-test="deleted-groups"]').exists()).toBe(false)
      expect(body().find('[data-test="withdraw"]').exists()).toBe(false)
      expect(body().text()).not.toContain('SF 読書会')
      expect(body().text()).not.toContain(TOP)
    }

    it('退会できると /login に「退会しました」が出る。下見を読むのは、はじめの1回だけ', async () => {
      const { router } = await openApp()
      expect(body().get('h1').text()).toBe('退会')
      expect(rows('deleted-groups')).toHaveLength(3)

      await send()

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/login'))
      await settle()
      expect(router.currentRoute.value.query).toEqual({})
      expect(body().get('[data-test="withdrawn"]').text()).toBe(WITHDRAWN)
      expect(body().text()).not.toContain(EXPIRED)
      expectNoDeletionContent()
      expect(body().find('nav[aria-label="メニュー"]').exists()).toBe(false)
      expect(fetchPreview()).toHaveBeenCalledTimes(1)
      expect(authApi.fetchMe).toHaveBeenCalledTimes(1)
      expect(withdraw()).toHaveBeenCalledTimes(1)
    })

    it('退会のあと履歴を戻っても、退会の画面の中身は出ない', async () => {
      const { router } = await openApp()
      await send()
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/login'))

      // 戻り先が設定の画面（退会の画面の履歴は、ログイン画面に置きかわっている）
      router.back()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.query.redirect).toBe('/settings/profile'),
      )
      await settle()
      expect(router.currentRoute.value.path).toBe('/login')
      expectNoDeletionContent()

      // ガードがログイン画面を足し直すので、何度戻ってもログイン画面
      router.back()
      await settle()
      expect(router.currentRoute.value.path).toBe('/login')
      expectNoDeletionContent()

      await router.push(PATH)
      await settle()
      expect(router.currentRoute.value.path).toBe('/login')
      expectNoDeletionContent()
      expect(fetchPreview()).toHaveBeenCalledTimes(1)
    })

    it('送っている間に期限切れの知らせが来ても、届いた 204 で「退会しました」になる', async () => {
      const reply = deferred<void>()
      withdraw().mockReturnValue(reply.promise)
      const { router, auth } = await openApp()
      await send()

      auth.expire()
      await settle()

      expect(auth.user).toEqual(me)
      expect(router.currentRoute.value.path).toBe(PATH)

      reply.resolve()
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/login'))
      await settle()
      expect(body().get('[data-test="withdrawn"]').text()).toBe(WITHDRAWN)
      expect(body().text()).not.toContain(EXPIRED)
    })

    it('401（更新もできない）は、戻り先を付けたログイン画面に期限切れの文を出す', async () => {
      withdraw().mockRejectedValue(unauthenticated())
      const { router } = await openApp()

      await send()

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/login'))
      await settle()
      expect(router.currentRoute.value.query).toEqual({ redirect: PATH })
      expect(body().text()).toContain(EXPIRED)
      expect(body().text()).not.toContain(WITHDRAWN)
      expectNoDeletionContent()
      expect(fetchPreview()).toHaveBeenCalledTimes(1)
    })
  })
})
