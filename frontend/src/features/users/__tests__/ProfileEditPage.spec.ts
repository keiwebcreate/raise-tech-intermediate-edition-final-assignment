import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import * as usersApi from '@/features/users/usersApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen, nextMillisecond } from '../../../shared/__tests__/mountScreen'
import UserAvatar from '../UserAvatar.vue'

vi.mock('@/features/users/usersApi')

const OLD = 'http://127.0.0.1:9091/icons/old.webp'
const NEW = 'http://127.0.0.1:9091/icons/new.webp'
const uploaded = { key: 'tmp/1/new.webp', url: 'http://127.0.0.1:9091/tmp/1/new.webp' }

const profile = (values: Partial<usersApi.UserProfile> = {}): usersApi.UserProfile => ({
  id: 1,
  username: 'taro',
  displayName: 'たろう',
  iconUrl: OLD,
  isMe: true,
  following: false,
  followedBy: false,
  bio: 'SF が好きです',
  joinedAt: '2026-12-01T00:00:00.000Z',
  readCount: 0,
  followingCount: 0,
  followerCount: 0,
  draftCount: 0,
  ...values,
})

describe('プロフィールの編集（S-06）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile())
    vi.mocked(usersApi.uploadIcon).mockResolvedValue(uploaded)
    vi.mocked(usersApi.updateProfile).mockResolvedValue(
      profile({ displayName: '山田', iconUrl: NEW }),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function open() {
    const mounted = await mountScreen('/settings/profile')
    nextMillisecond()
    return mounted
  }

  const nameInput = () => body().get<HTMLInputElement>('input[name="displayName"]')
  const bioInput = () => body().get<HTMLTextAreaElement>('textarea[name="bio"]')
  const saveButton = () => body().get<HTMLButtonElement>('button[type="submit"]')
  const shownIcon = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
    wrapper.getComponent(UserAvatar).props('iconUrl')

  async function type(name: string, bio?: string) {
    await nameInput().setValue(name)
    if (bio !== undefined) await bioInput().setValue(bio)
  }

  async function save() {
    await body().get('form').trigger('submit')
    await flushPromises()
  }

  async function chooseImage() {
    const input = body().get<HTMLInputElement>('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [new File(['x'], 'me.png', { type: 'image/png' })],
    })
    await input.trigger('change')
    await flushPromises()
  }

  const confirmOpen = () => body().text().includes('編集内容を破棄しますか？')

  it('今の表示名・自己紹介・アイコンと、文字数を出す', async () => {
    const { wrapper } = await open()

    expect(usersApi.fetchProfile).toHaveBeenCalledWith('me')
    expect(nameInput().element.value).toBe('たろう')
    expect(bioInput().element.value).toBe('SF が好きです')
    expect(shownIcon(wrapper)).toBe(OLD)
    expect(wrapper.text()).toContain('3/50')
    expect(wrapper.text()).toContain('8/160')
    expect(wrapper.text()).toContain('画像を変える')
    expect(wrapper.text()).toContain('画像を外す')
  })

  it.each(['\u3164', '\u200B', '\u2800', '　\u3164 \u200B\u2800'])(
    '見えない文字だけの表示名 %o は保存しない',
    async (name) => {
      const { wrapper } = await open()
      await type(name)
      await save()
      expect(usersApi.updateProfile).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('表示名を入力してください')
      expect(nameInput().element.value).toBe(name)
    },
  )

  it('文字数は、前後の空白を除いて数える', async () => {
    const { wrapper } = await open()

    await type('　じろう　', `\n${'あ'.repeat(161)}\n`)

    expect(wrapper.text()).toContain('3/50')
    expect(wrapper.get('[data-test="bio-count"]').text()).toBe('161/160')
    expect(wrapper.get('[data-test="bio-count"]').classes()).toContain('over')
  })

  it('自己紹介もアイコンもない人は、空の欄と「画像を選ぶ」だけ', async () => {
    vi.mocked(usersApi.fetchProfile).mockResolvedValue(profile({ bio: null, iconUrl: null }))

    const { wrapper } = await open()

    expect(bioInput().element.value).toBe('')
    expect(wrapper.text()).toContain('画像を選ぶ')
    expect(wrapper.text()).not.toContain('画像を外す')
  })

  it('読み込みに失敗したら、もう一度読み込める', async () => {
    vi.mocked(usersApi.fetchProfile).mockRejectedValueOnce(
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    )
    const { wrapper } = await mountScreen('/settings/profile')
    expect(wrapper.text()).toContain('読み込みに失敗しました')
    expect(wrapper.find('form').exists()).toBe(false)

    await click('[data-test="reload"]')

    expect(nameInput().element.value).toBe('たろう')
  })

  it('画像を変えていなければ、表示名と自己紹介だけを送る', async () => {
    await open()
    await type('山田', 'ミステリーも好きです')

    await save()

    expect(usersApi.updateProfile).toHaveBeenCalledWith({
      displayName: '山田',
      bio: 'ミステリーも好きです',
    })
    expect(vi.mocked(usersApi.updateProfile).mock.calls[0]![0]).not.toHaveProperty('iconKey')
  })

  it('画像を選ぶと見本が変わり、保存でキーを送る', async () => {
    const { wrapper } = await open()

    await chooseImage()
    expect(shownIcon(wrapper)).toBe(uploaded.url)
    await save()

    expect(usersApi.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ iconKey: uploaded.key }),
    )
  })

  it('画像を外すと、null を送る', async () => {
    const { wrapper } = await open()

    await click('[data-test="icon-remove"]')
    expect(shownIcon(wrapper)).toBeNull()
    await save()

    expect(usersApi.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ iconKey: null }))
  })

  it('画像を送っている間は、保存できない', async () => {
    vi.mocked(usersApi.uploadIcon).mockReturnValue(new Promise(() => {}))
    await open()

    await chooseImage()
    expect(saveButton().element.disabled).toBe(true)
    await save()

    expect(usersApi.updateProfile).not.toHaveBeenCalled()
  })

  // 保存できると画面を移るので、送っている間に打ち足した文字が消えないようにする
  it('送っているあいだは、表示名と自己紹介を書き換えられない', async () => {
    vi.mocked(usersApi.updateProfile).mockReturnValue(new Promise(() => {}))
    await open()
    expect(nameInput().attributes('readonly')).toBeUndefined()
    expect(bioInput().attributes('readonly')).toBeUndefined()

    await save()

    expect(nameInput().attributes('readonly')).toBeDefined()
    expect(bioInput().attributes('readonly')).toBeDefined()
  })

  // 画面が移るまでの間にもう一度送ると、2回「戻る」して、1つ余計に前の画面へ戻る
  it('保存できたあとは、もう一度送らない', async () => {
    const { router } = await open()
    router.options.history.state.back = '/users/taro'
    const back = vi.spyOn(router, 'back').mockImplementation(() => {})

    await save()
    await save()

    expect(usersApi.updateProfile).toHaveBeenCalledTimes(1)
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('入力の誤りは欄の下に出して、送らない', async () => {
    const { wrapper } = await open()
    await type('', 'あ'.repeat(161))

    await save()

    expect(wrapper.text()).toContain('表示名を入力してください')
    expect(wrapper.text()).toContain('自己紹介は160文字以内で入力してください')
    expect(usersApi.updateProfile).not.toHaveBeenCalled()
  })

  it('サーバーが断ったら、欄の下とアイコンの下に出して、入力を残す', async () => {
    vi.mocked(usersApi.updateProfile).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '入力に誤りがあります', {
        displayName: '表示名に使えない文字が含まれています',
        iconKey: '画像・動画が見つかりません。選び直してください',
      }),
    )
    const { wrapper } = await open()
    await type('山田')

    await save()

    expect(wrapper.text()).toContain('表示名に使えない文字が含まれています')
    expect(wrapper.get('[data-test="icon-error"]').text()).toBe(
      '画像・動画が見つかりません。選び直してください',
    )
    expect(nameInput().element.value).toBe('山田')

    await chooseImage() // 選び直したら、前の誤りは消す
    expect(wrapper.find('[data-test="icon-error"]').exists()).toBe(false)
  })

  it('500 は「保存に失敗しました。…」', async () => {
    vi.mocked(usersApi.updateProfile).mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', '失敗'))
    const { wrapper } = await open()

    await save()

    expect(wrapper.text()).toContain('保存に失敗しました。時間をおいて再度お試しください')
  })

  it('保存できたら、自分の名前とアイコンをそろえて、文言を出し、プロフィールへ移る', async () => {
    const { router, pinia } = await open()
    const replace = vi.spyOn(router, 'replace')
    await type('山田')

    await save()

    expect(useAuthStore(pinia).user).toMatchObject({ displayName: '山田', iconUrl: NEW })
    expect(useSnackbarStore(pinia).message).toBe('プロフィールを更新しました')
    expect(replace).toHaveBeenCalledWith('/users/taro')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/taro'))
    expect(confirmOpen()).toBe(false)
  })

  // 「←」で編集の画面に戻らないように、来た所へは「戻る」で帰る
  it.each(['/users/taro', '/users/Taro?tab=bookshelf&status=read'])(
    'ひとつ前が自分のプロフィール（%s）なら、戻る',
    async (previous) => {
      const { router } = await open()
      router.options.history.state.back = previous
      const back = vi.spyOn(router, 'back').mockImplementation(() => {})
      const replace = vi.spyOn(router, 'replace')

      await save()

      expect(back).toHaveBeenCalledTimes(1)
      expect(replace).not.toHaveBeenCalled()
    },
  )

  it('ひとつ前が他の人のプロフィールなら、戻らずに自分のプロフィールへ', async () => {
    const { router } = await open()
    router.options.history.state.back = '/users/taro2'
    const back = vi.spyOn(router, 'back').mockImplementation(() => {})

    await save()

    expect(back).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/taro'))
  })

  describe('アカウントの退会', () => {
    const link = () => body().get<HTMLAnchorElement>('[data-test="account-deletion-link"]')

    it('いちばん下に、退会の画面へのリンク「アカウントの退会」を出す', async () => {
      await open()

      expect(link().element.tagName).toBe('A')
      expect(link().text()).toBe('アカウントの退会')
      expect(link().attributes('href')).toBe('/settings/account')
      expect(
        saveButton().element.compareDocumentPosition(link().element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('プロフィールを読み込み中でも出す', async () => {
      vi.mocked(usersApi.fetchProfile).mockReturnValue(new Promise(() => {}))

      await mountScreen('/settings/profile')

      expect(body().find('.v-skeleton-loader').exists()).toBe(true)
      expect(link().attributes('href')).toBe('/settings/account')
    })

    it('プロフィールの読み込みに失敗しても出す', async () => {
      vi.mocked(usersApi.fetchProfile).mockRejectedValue(
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      )

      await mountScreen('/settings/profile')

      expect(body().text()).toContain('読み込みに失敗しました')
      expect(link().text()).toBe('アカウントの退会')
    })

    it('変えたまま押すと「編集内容を破棄しますか？」を出し、「キャンセル」で残る', async () => {
      const { router } = await open()
      await type('山田')

      await link().trigger('click', { button: 0 })
      await flushPromises()

      expect(confirmOpen()).toBe(true)
      expect(router.currentRoute.value.path).toBe('/settings/profile')
      await click('[data-test="cancel"]')
      expect(router.currentRoute.value.path).toBe('/settings/profile')
      expect(nameInput().element.value).toBe('山田')
    })
  })

  describe('離れるときの確認', () => {
    it.each([
      ['何も変えていない', async () => {}],
      [
        '元の値に戻した',
        async () => {
          await type('山田')
          await type('たろう')
        },
      ],
    ])('%sなら聞かない', async (_name, change) => {
      const { router } = await open()
      await change()

      await router.push('/')

      expect(router.currentRoute.value.path).toBe('/')
    })

    it.each([
      ['表示名', async () => type('山田')],
      ['自己紹介', async () => type('たろう', '')],
      ['画像', chooseImage],
      ['画像を外した', async () => click('[data-test="icon-remove"]')],
    ])('%sを変えたら聞く。「キャンセル」で残り、「破棄する」で移る', async (_name, change) => {
      const { router } = await open()
      await change()

      void router.push('/')
      await flushPromises()
      expect(confirmOpen()).toBe(true)
      await click('[data-test="cancel"]')
      expect(router.currentRoute.value.path).toBe('/settings/profile')

      void router.push('/')
      await flushPromises()
      await click('[data-test="confirm"]')

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
    })

    it('ログアウト・期限切れでは聞かない', async () => {
      const { router, pinia } = await open()
      await type('山田')
      useAuthStore(pinia).user = null

      await router.push('/login')

      expect(router.currentRoute.value.path).toBe('/login')
    })

    it('保存している間に離れたら、名前はそろえるが、画面は動かさない', async () => {
      let answer: (value: usersApi.UserProfile) => void = () => {}
      vi.mocked(usersApi.updateProfile).mockReturnValue(
        new Promise((resolve) => (answer = resolve)),
      )
      const { router, pinia } = await open()
      await type('山田')
      await save()

      void router.push('/')
      await flushPromises()
      await click('[data-test="confirm"]')
      const replace = vi.spyOn(router, 'replace')
      answer(profile({ displayName: '山田' }))
      await flushPromises()

      expect(useAuthStore(pinia).user).toMatchObject({ displayName: '山田' })
      expect(replace).not.toHaveBeenCalled()
      expect(router.currentRoute.value.path).toBe('/')
    })

    it('確認を出している間に保存できたら、行こうとした画面へ移る', async () => {
      let answer: (value: usersApi.UserProfile) => void = () => {}
      vi.mocked(usersApi.updateProfile).mockReturnValue(
        new Promise((resolve) => (answer = resolve)),
      )
      const { router } = await open()
      await type('山田')
      await save()
      void router.push('/')
      await flushPromises()

      answer(profile({ displayName: '山田' }))
      await flushPromises()

      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
    })
  })
})
