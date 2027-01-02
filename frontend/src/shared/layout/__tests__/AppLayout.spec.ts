import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

vi.mock('@/features/groups/groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/groups/groupsApi')>()),
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { VApp } from 'vuetify/components'
import { mdiBell, mdiBellOutline, mdiCalendar, mdiCalendarOutline } from '@mdi/js'

import * as authApi from '@/features/auth/authApi'
import { fetchUnreadCount } from '@/features/notifications/notificationsApi'
import { useAuthStore } from '@/features/auth/authStore'
import { useReadSuggestionStore } from '@/features/bookshelf/readSuggestionStore'
import { useComposerStore } from '@/features/posts/composerStore'
import * as usersApi from '@/features/users/usersApi'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { createAppVuetify } from '@/plugins/vuetify'
import { routes } from '@/router'
import { ApiError } from '@/shared/api/errors'
import AppLayout from '@/shared/layout/AppLayout.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { reloadPage } from '@/shared/reload'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { entry } from '../../../features/books/__tests__/fixtures'
import { profile } from '../../../features/follows/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../__tests__/browserStubs'

vi.mock('@/features/auth/authApi')
vi.mock('@/features/notifications/notificationsApi')
vi.mock('@/features/users/usersApi')
vi.mock('@/shared/reload')

const me = {
  id: 1,
  email: 'a@example.com',
  username: 'taro',
  displayName: 'たろう',
  iconUrl: null,
}

// メニューや引き出しは body の下に出るので、body の中を探す
const body = () => new DOMWrapper(document.body)

async function mountAt(width: number, path = '/') {
  vi.stubGlobal('innerWidth', width) // Vuetify は、作るときに画面の幅を読む
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.user = me
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  // 引き出しは、v-app の中でないと動かない
  const inApp = defineComponent(
    () => () => h(VApp, () => h(AppLayout, null, { default: () => h('p', '中身') })),
  )
  const wrapper = mount(inApp, {
    global: { plugins: [pinia, router, createAppVuetify()] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router, auth, pinia }
}

async function click(selector: string) {
  await body().get(selector).trigger('click')
  await flushPromises()
}

describe('AppLayout', () => {
  describe('記事を書く', () => {
    it.each([1280, 800])('幅 %i：投稿するの直後、nav の外に専用ボタンを出す', async (width) => {
      const { wrapper, router } = await mountAt(width)
      const link = wrapper.get('[data-test="write-article"]')
      expect(link.attributes('href')).toBe('/articles/new')
      expect(link.element.closest('nav')).toBeNull()
      expect(link.text()).toBe(width === 1280 ? '記事を書く' : '')
      expect(width !== 800 || link.attributes('aria-label') === '記事を書く').toBe(true)
      const compose = wrapper.get('[data-test="side-menu"] [data-test="compose"]').element
      expect(
        compose.compareDocumentPosition(link.element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      await link.trigger('click')
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/articles/new'))
    })
    it('375：引き出しはプロフィールの次に、記事を書く・記事の下書き・設定の順で出す', async () => {
      const { router } = await mountAt(375)
      await click('button[aria-label="メニューを開く"]')
      const links = body().get('.v-navigation-drawer').findAll('a')
      const profileIndex = links.findIndex((l) => l.attributes('href') === '/users/taro')
      expect(links[profileIndex + 1]!.text()).toBe('記事を書く')
      expect(links[profileIndex + 2]!.text()).toBe('記事の下書き')
      expect(links[profileIndex + 3]!.text()).toBe('設定')
      await links[profileIndex + 1]!.trigger('click')
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/articles/new'))
    })
    it.each([375, 1280])('/articles/new の幅 %i：帯とスマホのメニュー・＋を消す', async (width) => {
      const { wrapper, router } = await mountAt(width, '/articles/new')
      expect(router.currentRoute.value.name).toBe('article-new')
      expect(router.currentRoute.value.meta).toEqual({ ownBar: true, hideFab: true })
      expect(wrapper.find('header.top').exists()).toBe(false)
      expect(wrapper.find('[data-test="bottom-menu"]').exists()).toBe(false)
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(false)
      expect(wrapper.find('[data-test="side-menu"]').exists()).toBe(width === 1280)
    })
  })
  describe('記事の下書き（#140）', () => {
    it.each([1280, 800, 375])(
      '幅 %i：「プロフィール」と「設定」の間に「記事の下書き」を出し、一覧へ移る',
      async (width) => {
        const { wrapper, router } = await mountAt(width)
        if (width === 375) await click('button[aria-label="メニューを開く"]')
        const menu =
          width === 375
            ? body().get('.v-navigation-drawer')
            : wrapper.get('nav[aria-label="メニュー"]')
        const links = menu.findAll('a')
        const index = links.findIndex((link) => link.attributes('href') === '/articles/drafts')
        expect(index).toBeGreaterThan(0)
        const drafts = links[index]!
        expect(width === 800 ? drafts.attributes('aria-label') : drafts.text()).toBe('記事の下書き')
        const settings = links.findIndex((link) => link.attributes('href') === '/settings/profile')
        const profile = links.findIndex((link) => link.attributes('href') === '/users/taro')
        expect(index).toBeGreaterThan(profile)
        expect(index).toBe(settings - 1)
        // スマホの下のメニューには出さない
        expect(wrapper.find('[data-test="bottom-menu"] a[href="/articles/drafts"]').exists()).toBe(
          false,
        )
        await drafts.trigger('click')
        await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('article-drafts'))
      },
    )
  })
  describe('グループのスマホの＋（#111）', () => {
    async function setupGroup(path = '/groups/5', width = 375) {
      const mounted = await mountAt(width, path)
      // 未実装のモジュールでも既存の例を実行できるよう、この例を動かすときに読む
      const modulePath = '../fabGroupStore'
      const { useFabGroupStore } = await import(/* @vite-ignore */ modulePath)
      const fab = useFabGroupStore(mounted.pinia)
      const group = { id: 5, name: '<b>読書会</b>', joinPolicy: 'approval' as const }
      fab.set('/groups/5', group)
      await flushPromises()
      return { ...mounted, fab, group }
    }
    it('メンバーの投稿先が今の path と同じなら＋でそのグループを開く。場所は選び直せる', async () => {
      const { wrapper, pinia, group } = await setupGroup()
      vi.mocked(fetchPostableGroups).mockResolvedValue([group])
      const button = wrapper.get('[data-test="compose-fab"]')
      expect(button.attributes('aria-label')).toBe('投稿する')
      await button.trigger('click')
      await flushPromises()
      expect(useComposerStore(pinia).target).toEqual({ mode: 'create', group })
      expect(body().get('.v-select__selection').text()).toContain(group.name)
      expect(body().find('b').exists()).toBe(false)
      expect(body().find('[role="combobox"]').exists()).toBe(true)
    })
    it.each(['/groups/8', '/groups/5/settings'])(
      '%s では古い投稿先があっても＋は出ない',
      async (path) => {
        const { wrapper } = await setupGroup(path)
        expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(false)
      },
    )
    it('タブの query が替わっても同じ path の＋を出す', async () => {
      const { wrapper, router } = await setupGroup('/groups/5?tab=events')
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(true)
      await router.replace('/groups/5?tab=members')
      await flushPromises()
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(true)
    })
    it('退会で投稿先を消すと＋も消える', async () => {
      const { wrapper, fab } = await setupGroup()
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(true)
      fab.clear()
      await flushPromises()
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(false)
    })
    it('別グループに移ると新しいグループで開く', async () => {
      const { wrapper, fab, router, pinia } = await setupGroup()
      const group = { id: 8, name: '次の会', joinPolicy: 'open' as const }
      await router.push('/groups/8')
      fab.set('/groups/8', group)
      await flushPromises()
      await wrapper.get('[data-test="compose-fab"]').trigger('click')
      await flushPromises()
      expect(useComposerStore(pinia).target).toEqual({ mode: 'create', group })
    })
    it('別の人に替わると＋も開いていた下書きも消える', async () => {
      const { wrapper, auth, pinia } = await setupGroup()
      await wrapper.get('[data-test="compose-fab"]').trigger('click')
      await flushPromises()
      auth.user = { ...me, id: 2 }
      await flushPromises()
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(false)
      expect(useComposerStore(pinia).target).toBeNull()
      expect(body().find('textarea[name="content"]').exists()).toBe(false)
    })
    it.each([768, 1280])(
      '幅 %s の左の投稿するは、グループの投稿先があっても外から',
      async (width) => {
        const { wrapper, pinia } = await setupGroup('/groups/5', width)
        await wrapper.get('[data-test="side-menu"] [data-test="compose"]').trigger('click')
        await flushPromises()
        expect(useComposerStore(pinia).target).toEqual({ mode: 'create' })
      },
    )
    it('ホームでは古いグループ投稿先があっても普通の＋で外から開く', async () => {
      const { wrapper, pinia } = await setupGroup('/')
      await wrapper.get('[data-test="compose-fab"]').trigger('click')
      await flushPromises()
      expect(useComposerStore(pinia).target).toEqual({ mode: 'create' })
    })
  })
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(fetchUnreadCount).mockResolvedValue(0)
    vi.mocked(fetchPostableGroups).mockResolvedValue([])
    stubBrowserForVuetify()
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(
      profile({ id: 1, username: 'taro', isMe: true }),
    )
  })

  it('読了のおすすめは、どの画面でもここで出す', async () => {
    const { pinia } = await mountAt(1280)

    useReadSuggestionStore(pinia).suggest(entry({ status: 'read' }))
    await flushPromises()

    expect(body().text()).toContain('読み終えた感想を投稿しますか？')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  // 後に登録した方が先に動くので、部品を外してから、上の後片付けをする
  enableAutoUnmount(afterEach)

  it('画面の名前を見出しに出し、中身を表示する', async () => {
    const { wrapper } = await mountAt(1280)

    expect(wrapper.get('h1').text()).toBe('ホーム')
    expect(wrapper.text()).toContain('中身')
  })

  it('パソコンの幅：左のメニューに、できた項目だけを文字で出す', async () => {
    const { wrapper } = await mountAt(1280)

    const links = wrapper.get('nav[aria-label="メニュー"]').findAll('a')
    expect(links.map((link) => link.text())).toEqual([
      'ホーム',
      '検索',
      'グループ',
      '通知',
      'イベント',
      'プロフィール',
      '記事の下書き',
      '設定',
    ])
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/',
      '/search?tab=books',
      '/groups?tab=joined',
      '/notifications',
      '/events?tab=upcoming',
      '/users/taro',
      '/articles/drafts',
      '/settings/profile',
    ])
    expect(links[0]?.attributes('aria-current')).toBe('page')
    expect(wrapper.find('[data-test="side-menu"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('たろう')
    expect(wrapper.find('button[aria-label="メニューを開く"]').exists()).toBe(false)
  })

  it('タブレットの幅：アイコンだけのメニュー（読み上げる名前は付ける）', async () => {
    const { wrapper } = await mountAt(900)

    const link = wrapper.get('[data-test="side-menu"] a')
    expect(link.text()).toBe('')
    expect(link.attributes('aria-label')).toBe('ホーム')
    expect(wrapper.get('[data-test="side-menu"]').text()).not.toContain('たろう')
  })

  describe('通知のベル（#108）', () => {
    it.each(
      [1280, 900, 375].flatMap((width) => [0, 1, 99, 100].map((count) => ({ width, count }))),
    )('幅 $width 未読 $count 件：数と読み上げる名前', async ({ width, count }) => {
      vi.mocked(fetchUnreadCount).mockResolvedValue(count)
      const { wrapper } = await mountAt(width)
      const link = wrapper.get('nav[aria-label="メニュー"] a[href="/notifications"]')
      const badge = link.find('[data-test="unread-count"]')
      expect(badge.exists()).toBe(count > 0)
      expect(link.attributes('aria-label')).toBe(count === 0 ? '通知' : undefined)
      const textOnly = link.element.cloneNode(true) as HTMLElement
      textOnly.querySelectorAll('[aria-hidden="true"]').forEach((element) => element.remove())
      const name = textOnly.textContent?.replace(/\s/g, '') ?? ''
      expect(count === 0 ? null : name).toBe(
        count === 0 ? null : count === 100 ? '通知（未読100件以上）' : `通知（未読${count}件）`,
      )
      expect(badge.exists() ? badge.text() : null).toBe(
        count === 0 ? null : count === 100 ? '99+' : String(count),
      )
      const hidden = badge.exists()
        ? (badge.attributes('aria-hidden') ??
          badge.element.closest('[aria-hidden="true"]')?.getAttribute('aria-hidden'))
        : null
      expect(hidden).toBe(count === 0 ? null : 'true')
      expect(link.find('[aria-live]').exists()).toBe(false)
      expect(link.element.closest('[aria-live]')).toBeNull()
      expect(link.find('[role="status"], [role="alert"]').exists()).toBe(false)
      expect(link.text().includes('通知')).toBe(width === 1280 || count > 0)
    })

    it('出したときと path が変わったときに1回ずつ聞き、tab だけでは聞かない', async () => {
      const { router } = await mountAt(1280)
      expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
      await router.push('/groups?tab=joined')
      await flushPromises()
      expect(fetchUnreadCount).toHaveBeenCalledTimes(2)
      await router.push('/groups?tab=explore')
      await flushPromises()
      expect(fetchUnreadCount).toHaveBeenCalledTimes(2)
      await router.push('/notifications')
      await flushPromises()
      expect(fetchUnreadCount).toHaveBeenCalledTimes(3)
    })

    it('見えている間は60秒ごと、再表示ですぐ聞き、外したら止まる', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
      let hidden = false
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
      try {
        const { wrapper } = await mountAt(1280)
        expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(59_999)
        expect(fetchUnreadCount).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(fetchUnreadCount).toHaveBeenCalledTimes(2)
        hidden = true
        document.dispatchEvent(new Event('visibilitychange'))
        await vi.advanceTimersByTimeAsync(120_000)
        expect(fetchUnreadCount).toHaveBeenCalledTimes(2)
        hidden = false
        document.dispatchEvent(new Event('visibilitychange'))
        await flushPromises()
        expect(fetchUnreadCount).toHaveBeenCalledTimes(3)
        wrapper.unmount()
        await vi.advanceTimersByTimeAsync(60_000)
        document.dispatchEvent(new Event('visibilitychange'))
        await flushPromises()
        expect(fetchUnreadCount).toHaveBeenCalledTimes(3)
      } finally {
        Reflect.deleteProperty(document, 'hidden')
        vi.useRealTimers()
      }
    })

    it.each(
      [1280, 900, 375].flatMap((width) => ['/', '/notifications'].map((path) => ({ width, path }))),
    )('幅 $width の $path でベルの線と塗りを切り替える', async ({ width, path }) => {
      const { wrapper, router } = await mountAt(width, path)
      const link = wrapper.get('nav[aria-label="メニュー"] a[href="/notifications"]')
      expect(link.get('path').attributes('d')).toBe(
        path === '/notifications' ? mdiBell : mdiBellOutline,
      )
      expect(link.attributes('aria-current')).toBe(path === '/notifications' ? 'page' : undefined)
      if (path === '/') {
        await link.trigger('click', { button: 0 })
      }
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/notifications'))
    })

    it('通知のルートはログイン必須、見出し「通知」、戻るなし、スマホの＋あり', async () => {
      const { wrapper, router } = await mountAt(375, '/notifications')
      expect(router.currentRoute.value.name).toBe('notifications')
      expect(router.currentRoute.value.meta).toEqual({ title: '通知' })
      expect(wrapper.get('h1').text()).toBe('通知')
      expect(wrapper.find('button[aria-label="戻る"]').exists()).toBe(false)
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(true)
    })

    it('スマホの下は4項目。通知は引き出しに重ねて出さない', async () => {
      const { wrapper } = await mountAt(375)
      expect(wrapper.get('[data-test="bottom-menu"]').findAll('a')).toHaveLength(4)
      await click('button[aria-label="メニューを開く"]')
      expect(body().find('.v-navigation-drawer a[href="/notifications"]').exists()).toBe(false)
    })
  })

  describe('退会の画面（#122）', () => {
    it.each([375, 1280])(
      '幅 %i：ログイン必須のルートで、見出し「退会」と「←」を出す',
      async (width) => {
        const { wrapper, router } = await mountAt(width, '/settings/account')

        expect(router.currentRoute.value.name).toBe('account-deletion')
        expect(router.currentRoute.value.meta).toEqual({ title: '退会', back: true })
        expect(wrapper.get('h1').text()).toBe('退会')
        expect(wrapper.find('button[aria-label="戻る"]').exists()).toBe(true)
        expect(wrapper.find('button[aria-label="メニューを開く"]').exists()).toBe(false)
        // スマホの「＋」は、設定の画面と同じく出す
        expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(width === 375)
      },
    )

    it('メニューの項目は今のまま（退会は足さない。「設定」の行き先も変えない）', async () => {
      const { wrapper, router } = await mountAt(1280, '/settings/account')

      expect(router.currentRoute.value.name).toBe('account-deletion')
      const links = wrapper.get('nav[aria-label="メニュー"]').findAll('a')
      expect(links.map((link) => link.text())).toEqual([
        'ホーム',
        '検索',
        'グループ',
        '通知',
        'イベント',
        'プロフィール',
        '記事の下書き',
        '設定',
      ])
      expect(links.at(-1)?.attributes('href')).toBe('/settings/profile')
    })
  })

  it('イベントはスマホの下に出さず、引き出しでプロフィールの前に出す', async () => {
    const { wrapper, router } = await mountAt(375)
    expect(wrapper.find('[data-test="bottom-menu"] a[href^="/events"]').exists()).toBe(false)
    await click('button[aria-label="メニューを開く"]')
    const links = body().get('.v-navigation-drawer').findAll('a')
    const event = links.findIndex((link) => link.text() === 'イベント')
    const profile = links.findIndex((link) => link.attributes('href') === '/users/taro')
    expect(event).toBeGreaterThanOrEqual(0)
    expect(event + 1).toBe(profile)
    expect(links[event]!.attributes('href')).toBe('/events?tab=upcoming')
    await links[event]!.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/events?tab=upcoming'))
    expect(body().get('.v-navigation-drawer').classes()).not.toContain(
      'v-navigation-drawer--active',
    )
  })

  it.each([
    ['/', mdiCalendarOutline],
    ['/events?tab=hosting', mdiCalendar],
    ['/events?tab=past', mdiCalendar],
    ['/groups', mdiCalendarOutline],
  ])('%s のイベントのアイコン', async (path, icon) => {
    const { wrapper } = await mountAt(1280, path)
    const link = wrapper.get('nav[aria-label="メニュー"] a[href="/events?tab=upcoming"]')
    expect(link.get('path').attributes('d')).toBe(icon)
    expect(link.attributes('aria-current')).toBe(path.startsWith('/events') ? 'page' : undefined)
  })

  it('自分のイベントでは見出しを出し、戻るは出さず、スマホの＋を残す', async () => {
    const { wrapper } = await mountAt(375, '/events?tab=upcoming')
    expect(wrapper.get('h1').text()).toBe('自分のイベント')
    expect(wrapper.find('button[aria-label*="戻る"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(true)
  })

  it('スマホの幅：下にメニュー、左上の自分のアイコンで引き出し', async () => {
    const { wrapper } = await mountAt(375)

    expect(wrapper.find('[data-test="side-menu"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="bottom-menu"] a').attributes('aria-label')).toBe('ホーム')

    await click('button[aria-label="メニューを開く"]')

    expect(document.body.textContent).toContain('たろう')
    expect(document.body.textContent).toContain('@taro')
    expect(document.body.textContent).toContain('ログアウト')
  })

  it('A-01：幅375の引き出しには自分のアイコンが1個あり、閉じるボタンで閉じる', async () => {
    const { wrapper } = await mountAt(375)
    await click('button[aria-label="メニューを開く"]')

    const drawer = body().get('.v-navigation-drawer[aria-label="アカウント"]')
    expect(drawer.classes()).toContain('v-navigation-drawer--active')
    expect(
      wrapper
        .findAllComponents(UserAvatar)
        .filter((avatar) => drawer.element.contains(avatar.element)),
    ).toHaveLength(1)
    const close = drawer.find('button[data-test="close-drawer"][aria-label="閉じる"]')
    expect(close.exists()).toBe(true)
    await close.trigger('click')
    await flushPromises()

    expect(drawer.classes()).not.toContain('v-navigation-drawer--active')
  })

  it('スマホの幅：下はホーム・検索・グループ・通知、プロフィールと設定は引き出しの中', async () => {
    const { wrapper, router } = await mountAt(375)

    const bottom = wrapper.get('[data-test="bottom-menu"]').findAll('a')
    expect(bottom.map((link) => link.attributes('aria-label'))).toEqual([
      'ホーム',
      '検索',
      'グループ',
      '通知',
    ])

    await click('button[aria-label="メニューを開く"]')
    expect(body().get('.v-navigation-drawer a[href="/settings/profile"]').text()).toBe('設定')
    await body().get('a[href="/users/taro"]').trigger('click')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/taro'))
  })

  it('「グループ」は、/groups にいるときだけ塗りのアイコンにする', async () => {
    const icon = async (path: string) => {
      const { wrapper } = await mountAt(1280, path)
      const d = wrapper
        .get('nav[aria-label="メニュー"] a[href="/groups?tab=joined"] path')
        .attributes('d')
      wrapper.unmount()
      return d
    }

    const elsewhere = await icon('/')
    const here = await icon('/groups?tab=explore')

    expect(here).toBeTruthy()
    expect(here).not.toBe(elsewhere)
  })

  // グループの中に書いたつもりの文が全員に見えないように、グループのページと設定では「＋」を出さない
  it.each([
    ['/groups', true],
    ['/groups/5', false],
    ['/groups/5/settings', false],
  ])('スマホの幅：%s の右下の「＋」を出すか（%s）', async (path, shown) => {
    const { wrapper } = await mountAt(375, path)

    expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(shown)
  })

  it.each([
    [1280, '/groups/5'],
    [1280, '/groups/5/settings'],
    [900, '/groups/5'],
    [900, '/groups/5/settings'],
  ])('幅 %i：%s でも、左の「投稿する」は出す', async (width, path) => {
    const { wrapper } = await mountAt(width, path)

    expect(wrapper.find('[data-test="side-menu"] [data-test="compose"]').exists()).toBe(true)
  })

  it.each([
    ['/groups', 'グループ'],
    ['/groups/5/settings', 'グループの設定'],
  ])('%s の見出しは「%s」', async (path, title) => {
    const { wrapper } = await mountAt(1280, path)

    expect(wrapper.find('h1').exists()).toBe(true)
    expect(wrapper.get('h1').text()).toBe(title)
  })

  it.each(['/groups/5', '/groups/5/settings'])('%s は「←」', async (path) => {
    const { wrapper } = await mountAt(375, path)

    expect(wrapper.find('button[aria-label="戻る"]').exists()).toBe(true)
  })

  // 「←」のある画面を開く。「前の画面があるか」は、ルーターが履歴に書く back で見る
  async function openDetail(previous: string | null) {
    const mounted = await mountAt(375)
    mounted.router.addRoute({
      path: '/detail',
      component: { render: () => null },
      meta: { title: '本', back: true },
    })
    await mounted.router.push('/detail')
    await flushPromises()
    mounted.router.options.history.state.back = previous
    const goBack = vi.spyOn(mounted.router, 'back').mockImplementation(() => {})
    return { ...mounted, goBack }
  }

  it('「←」のある画面：前の画面があれば、ひとつ前へ戻る', async () => {
    const { wrapper, router, goBack } = await openDetail('/search')

    // スマホの帯は、自分のアイコンの代わりに「←」
    expect(wrapper.find('button[aria-label="メニューを開く"]').exists()).toBe(false)
    await click('button[aria-label="戻る"]')

    expect(goBack).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/detail')
  })

  it('「←」のある画面：URL を直接開いたときは、ホームへ移る', async () => {
    const { router, goBack } = await openDetail(null)

    await click('button[aria-label="戻る"]')

    expect(goBack).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  it('スマホの幅：自分のプロフィールは「←」でなく自分のアイコン（ここからログアウトできる）', async () => {
    const { wrapper } = await mountAt(375, '/users/taro')

    expect(wrapper.find('button[aria-label="戻る"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="メニューを開く"]').exists()).toBe(true)
  })

  it.each([
    [375, '/users/hanako'],
    [1280, '/users/taro'],
  ])('幅 %i の %s は「←」', async (width, path) => {
    const { wrapper } = await mountAt(width, path)

    expect(wrapper.find('button[aria-label="戻る"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="メニューを開く"]').exists()).toBe(false)
  })

  it('スマホの幅：引き出しで今いる画面を押しても、引き出しは閉じる', async () => {
    await mountAt(375, '/users/taro')
    await click('button[aria-label="メニューを開く"]')
    const drawer = () => body().get('.v-navigation-drawer')
    expect(drawer().classes()).toContain('v-navigation-drawer--active')

    await click('.v-navigation-drawer a[href="/users/taro"]')

    expect(drawer().classes()).not.toContain('v-navigation-drawer--active')
  })

  it('画面が決めた見出しは、その URL でだけ出す', async () => {
    const { wrapper, router, pinia } = await mountAt(1280)

    usePageTitleStore(pinia).set('/', 'はなこ')
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('はなこ')

    router.addRoute({ path: '/other', component: { render: () => null }, meta: { title: '本' } })
    await router.push('/other')
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('本')
  })

  describe('「投稿する」（M-01 を開く）', () => {
    it.each([
      // タブレットはアイコンだけなので、読み上げる名前を付ける
      ['パソコン', 1280, '投稿する', undefined],
      ['タブレット', 900, '', '投稿する'],
    ])('%sの幅：左のメニューのボタンで開く', async (_name, width, text, label) => {
      const { wrapper, pinia } = await mountAt(width)
      const button = wrapper.get('[data-test="side-menu"] [data-test="compose"]')
      expect(button.text()).toBe(text)
      expect(wrapper.find('[data-test="compose-fab"]').exists()).toBe(false)
      expect(button.attributes('aria-label')).toBe(label)

      await button.trigger('click')
      await flushPromises()

      expect(useComposerStore(pinia).target).toEqual({ mode: 'create' })
      expect(document.body.querySelector('textarea[name="content"]')).not.toBeNull()
    })

    it('スマホの幅：右下の丸いボタンで開く', async () => {
      const { wrapper, pinia } = await mountAt(375)
      const fab = wrapper.get('[data-test="compose-fab"]')
      expect(fab.attributes('aria-label')).toBe('投稿する')

      await fab.trigger('click')
      await flushPromises()

      expect(useComposerStore(pinia).target).toEqual({ mode: 'create' })
    })
  })

  it('画面の下の文言を出す', async () => {
    const { pinia } = await mountAt(1280)

    useSnackbarStore(pinia).show('本棚に保存しました')
    await flushPromises()

    expect(document.body.textContent).toContain('本棚に保存しました')
  })

  it.each([
    [1280, 'button[aria-label*="アカウントのメニュー"]'],
    [900, 'button[aria-label*="アカウントのメニュー"]'],
    [375, 'button[aria-label="メニューを開く"]'],
  ])('幅 %i：確認なしでログアウトして、ログイン画面へ', async (width, opener) => {
    const { router, auth } = await mountAt(width)

    await click(opener)
    await click('[data-test="logout"]')

    expect(authApi.logout).toHaveBeenCalledTimes(1)
    expect(auth.user).toBeNull()
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/login'))
  })

  it('ログアウトに失敗したら、文言を出して、ログイン中のまま', async () => {
    vi.mocked(authApi.logout).mockRejectedValue(
      new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました。時間をおいて再度お試しください'),
    )
    const { router, auth } = await mountAt(1280)

    await click('button[aria-label*="アカウントのメニュー"]')
    await click('[data-test="logout"]')

    expect(document.body.textContent).toContain(
      '通信に失敗しました。時間をおいて再度お試しください',
    )
    expect(auth.user).toEqual(me)
    expect(router.currentRoute.value.fullPath).toBe('/')
  })

  it('B-09：ログアウトの500では操作に合った文言を出し、ログイン中のまま', async () => {
    vi.mocked(authApi.logout).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'サーバー内部の文言'),
    )
    const { router, auth } = await mountAt(1280)

    await click('button[aria-label*="アカウントのメニュー"]')
    await click('[data-test="logout"]')

    expect(authApi.logout).toHaveBeenCalledTimes(1)
    expect(auth.user).toEqual(me)
    expect(router.currentRoute.value.fullPath).toBe('/')
    const snackbar = body().get('.v-snackbar--active .v-snackbar__content')
    expect(snackbar.text()).toBe('ログアウトに失敗しました。時間をおいて再度お試しください')
    expect(body().text()).not.toContain('サーバー内部の文言')
  })

  // 前のお知らせに続けて出ても、5秒出る（#143）。時計は Vuetify の部品が持つので、部品ごと描いて確かめる
  describe('お知らせを続けて出したとき', () => {
    const shownTexts = () =>
      [...document.querySelectorAll('.v-snackbar--active .v-snackbar__content')].map((content) =>
        content.textContent?.trim(),
      )

    it.each(['B', 'A'])(
      'A の4.9秒後に %s を出したら、そこから5秒を数え直す（同じ文でも同じ）',
      async (next) => {
        const { pinia } = await mountAt(1280)
        const snackbar = useSnackbarStore(pinia)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
          snackbar.show('A')
          await vi.advanceTimersByTimeAsync(0)
          await vi.advanceTimersByTimeAsync(4900)
          snackbar.show(next)
          await vi.advanceTimersByTimeAsync(0)
          await vi.advanceTimersByTimeAsync(4900)

          expect(snackbar.visible).toBe(true)
          expect(shownTexts()).toEqual([next])

          await vi.advanceTimersByTimeAsync(200)
          expect(snackbar.visible).toBe(false)
        } finally {
          vi.useRealTimers()
        }
      },
    )
  })

  describe('別のアカウントに切り替わった知らせ（#143）', () => {
    const MESSAGE = '別のアカウントに切り替わっています。ページを読み込み直してください'

    it.each([1280, 375])(
      '幅 %i：知らせがあるときだけ、中身の前に文と「もう一度読み込む」を出し、押すと読み込み直す',
      async (width) => {
        const { wrapper, pinia } = await mountAt(width)
        const reload = () =>
          wrapper.findAll('button').filter((button) => button.text() === 'もう一度読み込む')
        expect(wrapper.find('[data-test="user-changed"]').exists()).toBe(false)
        expect(reload()).toHaveLength(0)

        // 未実装でも、ほかの例が動くように、この例の中で読む
        const modulePath = '../../userChangedStore'
        const { useUserChangedStore } = await import(/* @vite-ignore */ modulePath)
        useUserChangedStore(pinia).show(MESSAGE)
        await flushPromises()

        const alert = wrapper.get('[data-test="user-changed"]')
        // テストの中では、v-alert に付けた data-test は transition の代わりの要素に付き、role は内側になる
        expect(
          wrapper
            .find(
              '[data-test="user-changed"][role="alert"], [data-test="user-changed"] [role="alert"]',
            )
            .exists(),
        ).toBe(true)
        expect(alert.text()).toContain(MESSAGE)
        const content = wrapper.findAll('p').find((p) => p.text() === '中身')!
        expect(
          alert.element.compareDocumentPosition(content.element) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        expect(reload()).toHaveLength(1)

        await reload()[0]!.trigger('click')
        expect(reloadPage).toHaveBeenCalledTimes(1)
      },
    )
  })

  describe('自分のアイコン', () => {
    const URL = 'http://127.0.0.1:9091/icons/me.webp'
    const icons = (wrapper: Awaited<ReturnType<typeof mountAt>>['wrapper']) =>
      wrapper.findAllComponents(UserAvatar).map((avatar) => avatar.props('iconUrl'))

    it.each([
      ['パソコン', 1280],
      ['スマホ（上の帯と引き出し）', 375],
    ])('%sの幅：ログイン中の人の画像を出し、変わったらそろえる', async (_name, width) => {
      vi.mocked(usersApi.fetchProfile).mockReturnValue(new Promise(() => {}))
      const { wrapper, auth } = await mountAt(width)
      if (width < 768) await click('button[aria-label="メニューを開く"]')
      expect(icons(wrapper).every((url) => url === null)).toBe(true)

      auth.user = { ...me, iconUrl: URL }
      await flushPromises()

      expect(icons(wrapper)).toEqual(width < 768 ? [URL, URL] : [URL])
    })

    it('引き出しは、開くたびに読んだプロフィールの画像があれば、そちらを出す', async () => {
      const fresh = 'http://127.0.0.1:9091/icons/fresh.webp'
      vi.mocked(usersApi.fetchProfile).mockResolvedValue(
        profile({ id: 1, username: 'taro', isMe: true, iconUrl: fresh }),
      )
      const { wrapper, auth } = await mountAt(375)
      auth.user = { ...me, iconUrl: URL }

      await click('button[aria-label="メニューを開く"]')

      expect(icons(wrapper)).toEqual([URL, fresh])
    })
  })

  describe('引き出しのフォロー数（M-08）', () => {
    const open = 'button[aria-label="メニューを開く"]'
    const links = () =>
      body()
        .findAll('.v-navigation-drawer .counts a')
        .map((link) => [link.attributes('href'), link.text().replace(/\s+/g, ' ')])

    it('開くたびに読み、S-07 へのリンクを出す。押すと閉じる', async () => {
      const { router } = await mountAt(375)
      expect(usersApi.fetchProfile).not.toHaveBeenCalled()

      await click(open)

      expect(usersApi.fetchProfile).toHaveBeenCalledWith('me')
      expect(links()).toEqual([
        ['/users/taro/following', '12 フォロー'],
        ['/users/taro/followers', '34 フォロワー'],
      ])
      await click('.v-navigation-drawer a[href="/users/taro/following"]')
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/taro/following'))
      expect(body().get('.v-navigation-drawer').classes()).not.toContain(
        'v-navigation-drawer--active',
      )
    })

    it('読めるまでと、失敗のときは何も出さない', async () => {
      vi.mocked(usersApi.fetchProfile).mockRejectedValue(
        new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました'),
      )
      await mountAt(375)

      await click(open)

      expect(links()).toEqual([])
      expect(body().get('.v-navigation-drawer').text()).not.toContain('フォロワー')
    })

    it('利用者が替わったら消す', async () => {
      const { auth } = await mountAt(375)
      await click(open)

      auth.user = { ...me, id: 2, username: 'jiro' }
      await flushPromises()

      expect(links()).toEqual([])
    })
  })
})
