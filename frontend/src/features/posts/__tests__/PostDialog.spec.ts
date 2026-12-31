import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

vi.mock('@/features/groups/groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/groups/groupsApi')>()),
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))

import BookPickerDialog from '@/features/books/BookPickerDialog.vue'
import { useComposerStore } from '@/features/posts/composerStore'
import PostDialog from '@/features/posts/PostDialog.vue'
import PostForm from '@/features/posts/PostForm.vue'
import { fillEvent } from '../../events/__tests__/fillEvent'
import { copyDraft, copyFields, COPY_MESSAGE } from '../../events/__tests__/copyFixtures'
import EventFields from '@/features/events/EventFields.vue'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { book } from '../../books/__tests__/fixtures'
import { post, postDetail } from './fixtures'
import { eventDetail } from '../../events/__tests__/fixtures'
import { mountPart } from './mountPosts'
import { approvalGroup, choosePlace, openGroup } from './postPlaceHelpers'

vi.mock('@/features/posts/postsApi')

const DISCARD = '編集内容を破棄しますか？'

describe('PostDialog（M-01）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(fetchPostableGroups).mockResolvedValue([])
    stubBrowserForVuetify()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('複製から開く', () => {
    it('イベントの写した値と本・案内が入り、日時の6つの選択欄は空', async () => {
      const { wrapper, composer, open, textareaValue } = await setup()
      await open(() => composer.openNew(copyDraft()))
      expect(body().find('[role="dialog"][aria-label="新しい投稿"]').exists()).toBe(true)
      expect(body().get('[data-test="kind-event"]').attributes('aria-pressed')).toBe('true')
      expect(textareaValue()).toBe('写した説明')
      expect(body().get<HTMLInputElement>('input[name="event.title"]').element.value).toBe(
        '写した読書会',
      )
      expect(body().get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe(
        'https://meet.example/copy',
      )
      expect(body().get<HTMLInputElement>('input[name="event.capacity"]').element.value).toBe('8')
      expect(body().get('[data-test="attached-book"]').text()).toContain(book.title)
      expect(body().get('[data-test="place-dropped"]').text()).toBe(COPY_MESSAGE)
      for (const name of ['startsAt', 'endsAt', 'deadlineAt'])
        expect(body().get<HTMLInputElement>(`input[name="event.${name}"]`).element.value).toBe('')
      const times = wrapper.getComponent(EventFields).findAllComponents({ name: 'VSelect' })
      expect(times).toHaveLength(6)
      for (const time of times) expect(time.get<HTMLInputElement>('input').element.value).toBe('')
      await click('[data-test="kind-normal"]')
      expect(body().find('input[name="event.title"]').exists()).toBe(false)
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })

    it('触らず閉じると確認なし、題名を直すと確認し、破棄した次の入力に残さない', async () => {
      const { composer, open, textareaValue } = await setup()
      const draft = copyDraft()
      await open(() => composer.openNew(draft))
      expect(body().get<HTMLInputElement>('input[name="event.title"]').element.value).toBe(
        '写した読書会',
      )
      await click('[data-test="close"]')
      expect(composer.target).toBeNull()
      expect(body().text()).not.toContain(DISCARD)
      await open(() => composer.openNew(draft))
      await body().get('input[name="event.title"]').setValue('変更した題名')
      await click('[data-test="close"]')
      expect(body().text()).toContain(DISCARD)
      await click('[data-test="confirm"]')
      await open(() => composer.openNew())
      expect(textareaValue()).toBe('')
      expect(body().find('[data-test="attached-book"]').exists()).toBe(false)
      expect(body().find('[data-test="place-dropped"]').exists()).toBe(false)
      await click('[data-test="kind-event"]')
      expect(body().get<HTMLInputElement>('input[name="event.title"]').element.value).toBe('')
      await body().get('input[name="event.locationType"][value="online"]').setValue()
      expect(body().get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe('')
    })

    it('開いたまま別の下書きに差し替えると、説明・URL・本・案内が混ざらない（:key）', async () => {
      const { composer, open, textareaValue } = await setup()
      const draft = copyDraft()
      await open(() => composer.openNew(draft))
      await body().get('textarea[name="content"]').setValue('前の書きかけ')
      await body().get('input[name="event.locationType"][value="online"]').setValue()
      await body().get('input[name="event.onlineUrl"]').setValue('https://meet.example/previous')
      await open(() =>
        composer.openNew({
          kind: 'event',
          content: '次の説明',
          event: copyFields({ title: '次の題名', onlineUrl: 'https://meet.example/next' }),
        }),
      )
      expect(textareaValue()).toBe('次の説明')
      expect(body().get<HTMLInputElement>('input[name="event.title"]').element.value).toBe(
        '次の題名',
      )
      expect(body().get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe(
        'https://meet.example/next',
      )
      expect(body().find('[data-test="attached-book"]').exists()).toBe(false)
      expect(body().find('[data-test="place-dropped"]').exists()).toBe(false)
      // 同じオブジェクトで開き直しても、前に入力した文は残さない。
      await open(() => composer.openNew(draft))
      expect(textareaValue()).toBe('写した説明')
      expect(body().get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe(
        'https://meet.example/copy',
      )
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })
  })

  describe('グループからイベントを開く（#111）', () => {
    it.each([
      { kind: 'event' as const, group: openGroup },
      { kind: 'event' as const, group: approvalGroup },
      { kind: 'normal' as const, group: openGroup },
      { kind: undefined, group: approvalGroup },
      { kind: 'event' as const, group: undefined },
    ])('$kind と $group.name から始め、次に開くとふつう・外に戻る', async (draft) => {
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup, approvalGroup])
      const { wrapper, composer, open } = await setup()
      await open(() => composer.openNew(draft))
      expect(
        body()
          .get(`[data-test="kind-${draft.kind ?? 'normal'}"]`)
          .attributes('aria-pressed'),
      ).toBe('true')
      expect(body().find('input[name="event.title"]').exists()).toBe(draft.kind === 'event')
      const form = wrapper.getComponent(PostForm)
      expect(form.get('.v-select__selection').text()).toContain(
        draft.group?.name ?? '自分のタイムライン',
      )
      expect(form.findComponent({ name: 'PostPlaceField' }).exists()).toBe(true)
      if (draft.group) {
        await choosePlace(form, draft.group.id === 5 ? approvalGroup.name : openGroup.name)
      }
      await click('[data-test="close"]')
      await open(() => composer.openNew())
      expect(body().get('[data-test="kind-normal"]').attributes('aria-pressed')).toBe('true')
      expect(wrapper.getComponent(PostForm).get('.v-select__selection').text()).toBe(
        '自分のタイムライン',
      )
    })
  })

  describe('出す場所の受け渡し（#103）', () => {
    beforeEach(() => vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup, approvalGroup]))

    it('draft.group から始まり、場所だけ変えて閉じても確認を出さない', async () => {
      const { wrapper, composer, open } = await setup()
      await open(() => composer.openNew({ group: openGroup }))
      const form = wrapper.getComponent(PostForm)
      expect(form.get('.v-select__selection').text()).toContain(openGroup.name)
      await choosePlace(form, approvalGroup.name)
      await click('[data-test="close"]')
      expect(body().text()).not.toContain(DISCARD)
      expect(composer.target).toBeNull()
      await open(() => composer.openNew())
      expect(wrapper.getComponent(PostForm).get('.v-select__selection').text()).toBe(
        '自分のタイムライン',
      )
      expect(fetchPostableGroups).toHaveBeenCalledTimes(2)
    })

    it.each([
      ['本のページ', { book }],
      ['読了のおすすめ（公開）', { book, content: '読み終えました' }],
      ['読了のおすすめ（自分だけ）', { book, notice: '投稿はほかの人にも見えます' }],
      ['左のメニュー', {}],
    ] as const)('%s の group なしの下書きは外から始まる', async (_source, draft) => {
      const { wrapper, composer, open } = await setup()
      await open(() => composer.openNew({ group: openGroup }))
      await click('[data-test="close"]')
      await open(() => composer.openNew(draft))
      expect(wrapper.getComponent(PostForm).get('.v-select__selection').text()).toBe(
        '自分のタイムライン',
      )
    })
  })

  it('イベント編集では種類の切り替えがなく、詳細の値と URL が欄に入る', async () => {
    const { composer, open } = await setup()
    await open(() =>
      composer.openEdit(
        postDetail({
          type: 'event',
          event: eventDetail({ onlineUrl: 'https://meet.example/host' }),
        }),
      ),
    )
    expect(body().find('[aria-label="投稿の種類"]').exists()).toBe(false)
    expect(body().get<HTMLInputElement>('input[name="event.title"]').element.value).toBe(
      '1月の読書会',
    )
    expect(body().get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe(
      'https://meet.example/host',
    )
    expect(body().get<HTMLInputElement>('input[name="event.capacity"]').element.value).toBe('6')
    expect(body().get<HTMLInputElement>('input[name="event.startsAt"]').element.value).toBe(
      '2027-01-10',
    )
  })

  describe('投稿の種類（#83）', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
    })
    afterEach(() => vi.useRealTimers())

    it('新規の初期値はふつう。切り替えを選んだだけなら確認なしで閉じ、開き直しもふつう', async () => {
      const { composer, open } = await setup()
      await open(() => composer.openNew())
      expect(body().get('[aria-label="投稿の種類"]').attributes('role')).toBe('group')
      expect(body().get('[data-test="kind-normal"]').text()).toBe('ふつう')
      expect(body().get('[data-test="kind-event"]').text()).toBe('イベント')
      expect(body().get('[data-test="kind-normal"]').attributes('aria-pressed')).toBe('true')
      await click('[data-test="kind-event"]')
      expect(body().get('[data-test="kind-event"]').attributes('aria-pressed')).toBe('true')
      expect(body().get('[data-test="kind-normal"]').attributes('aria-pressed')).toBe('false')
      await click('[data-test="close"]')
      expect(composer.target).toBeNull()
      await open(() => composer.openNew())
      expect(body().get('[data-test="kind-normal"]').attributes('aria-pressed')).toBe('true')
    })

    it('編集では種類を出さない', async () => {
      const { composer, open } = await setup()
      await open(() => composer.openEdit(post()))
      expect(body().find('[aria-label="投稿の種類"]').exists()).toBe(false)
      expect(body().find('[data-test="kind-event"]').exists()).toBe(false)
    })

    it('題名だけ入れてふつうに戻しても、閉じる前に確認し、戻ると入力が残る', async () => {
      const { composer, open } = await setup()
      await open(() => composer.openNew())
      await click('[data-test="kind-event"]')
      await body().get('input[name="event.title"]').setValue('書きかけ')
      await click('[data-test="kind-normal"]')
      await click('[data-test="close"]')
      expect(body().text()).toContain(DISCARD)
      await click('[data-test="cancel"]')
      await click('[data-test="kind-event"]')
      expect(body().get<HTMLInputElement>('input[name="event.title"]').element.value).toBe(
        '書きかけ',
      )
      await click('[data-test="close"]')
      await click('[data-test="confirm"]')
      await open(() => composer.openNew())
      await click('[data-test="kind-event"]')
      expect(body().get<HTMLInputElement>('input[name="event.title"]').element.value).toBe('')
    })

    it('送信中は種類を切り替えられない', async () => {
      vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
      const { wrapper, composer, open, type } = await setup()
      await open(() => composer.openNew())
      await click('[data-test="kind-event"]')
      await type('説明')
      await fillEvent(wrapper.getComponent(PostForm))
      await body().get('form').trigger('submit')
      await flushPromises()
      for (const kind of ['normal', 'event'])
        expect(body().get(`[data-test="kind-${kind}"]`).attributes('disabled')).toBeDefined()
    })
  })

  async function setup() {
    const { wrapper, pinia, router } = await mountPart(PostDialog)
    const composer = useComposerStore(pinia)
    const type = async (text: string) => {
      await body().get('textarea[name="content"]').setValue(text)
      await flushPromises()
    }
    const open = async (start: () => void) => {
      start()
      await flushPromises()
    }
    const textareaValue = () =>
      (body().get('textarea[name="content"]').element as HTMLTextAreaElement).value
    return { wrapper, composer, type, open, textareaValue, router }
  }

  describe('記事へ移る', () => {
    it.each(['cancel', 'escape'] as const)(
      '書きかけの確認を %s で閉じると記事ボタンへフォーカスを戻す',
      async (answer) => {
        const { composer, open, type, textareaValue, router } = await setup()
        await open(() => composer.openNew())
        await type('残す本文')
        await click('[data-test="kind-article"]')
        const dialog = body()
          .findAll('[role="dialog"]')
          .find(
            (item) => item.text().includes(DISCARD) && item.attributes('aria-label') === '確認',
          )!
        const cancel = dialog.get<HTMLButtonElement>('[data-test="cancel"]')
        // Vuetify は最前面のダイアログを次のタイマーで確定する。
        await new Promise((resolve) => setTimeout(resolve, 0))
        cancel.element.focus()
        if (answer === 'cancel') await cancel.trigger('click')
        else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await vi.waitFor(() =>
          expect(document.activeElement).toBe(body().get('[data-test="kind-article"]').element),
        )
        expect(textareaValue()).toBe('残す本文')
        expect(composer.target).not.toBeNull()
        expect(router.currentRoute.value.path).toBe('/search')
      },
    )
    it('書きかけがなければ閉じて記事へ移り、種類の切り替えにはしない', async () => {
      const { composer, open, router } = await setup()
      await open(() => composer.openNew())
      expect(body().get('[data-test="kind-article"]').text()).toBe('記事')
      expect(body().get('[data-test="kind-article"]').attributes('aria-pressed')).toBeUndefined()
      await click('[data-test="kind-article"]')
      await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/articles/new'))
      expect(composer.target).toBeNull()
      expect(body().text()).not.toContain(DISCARD)
    })
    it.each(['discard', 'cancel'] as const)(
      '書きかけがあれば確認して %s に従う',
      async (answer) => {
        const { composer, open, type, textareaValue, router } = await setup()
        await open(() => composer.openNew())
        await type('残す本文')
        await click('[data-test="kind-article"]')
        expect(body().text()).toContain(DISCARD)
        expect(router.currentRoute.value.path).toBe('/search')
        await click(`[data-test="${answer === 'discard' ? 'confirm' : 'cancel'}"]`)
        await vi.waitFor(() =>
          expect(router.currentRoute.value.fullPath).toBe(
            answer === 'discard' ? '/articles/new' : '/search',
          ),
        )
        expect(composer.target === null).toBe(answer === 'discard')
        const remaining = answer === 'discard' ? null : textareaValue()
        expect(remaining).toBe(answer === 'discard' ? null : '残す本文')
      },
    )
    it('選んだ出す場所だけを引き継ぎ、本文・本・イベントを URL に入れない', async () => {
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup])
      const { composer, open, type, router } = await setup()
      await open(() => composer.openNew({ book, content: '持ち越さない本文' }))
      await type('変更した本文')
      await choosePlace(body(), openGroup.name)
      await click('[data-test="kind-article"]')
      await click('[data-test="confirm"]')
      await vi.waitFor(() =>
        expect(router.currentRoute.value.fullPath).toBe('/articles/new?group=5'),
      )
      expect(router.currentRoute.value.query).toEqual({ group: '5' })
      expect(composer.target).toBeNull()
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })
    // 外れたグループを引き継ぐと、記事の画面でも「投稿できません」を知らせられる
    it.each(['開いたとき', '投稿が409', '複製'] as const)(
      'グループが外れてから（%s）記事へ移ると、そのグループの番号を引き継ぐ',
      async (source) => {
        vi.mocked(fetchPostableGroups).mockResolvedValue(source === '投稿が409' ? [openGroup] : [])
        const { composer, open, type, router } = await setup()
        if (source === '開いたとき') await open(() => composer.openNew({ group: openGroup }))
        else if (source === '複製')
          await open(() =>
            composer.openNew({
              dropped: { id: openGroup.id, from: openGroup.name, message: COPY_MESSAGE },
            }),
          )
        else {
          vi.mocked(postsApi.createPost).mockRejectedValue(
            new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
          )
          await open(() => composer.openNew({ group: openGroup }))
          await type('本文')
          vi.mocked(fetchPostableGroups).mockResolvedValue([])
          await body().get('form').trigger('submit')
          await flushPromises()
        }
        expect(body().find('[data-test="place-dropped"]').exists()).toBe(true)
        await click('[data-test="kind-article"]')
        if (source === '投稿が409') await click('[data-test="confirm"]')
        await vi.waitFor(() =>
          expect(router.currentRoute.value.fullPath).toBe('/articles/new?group=5'),
        )
        expect(composer.target).toBeNull()
      },
    )
    it('編集では記事の入口がない', async () => {
      const { composer, open } = await setup()
      await open(() => composer.openEdit(post()))
      expect(body().find('[data-test="kind-article"]').exists()).toBe(false)
    })
    it('記事への移動をキャンセルしたあと×で破棄しても、記事へ移らない', async () => {
      const { composer, open, type, router } = await setup()
      await open(() => composer.openNew())
      await type('書きかけ')
      await click('[data-test="kind-article"]')
      await click('[data-test="cancel"]')
      await click('[data-test="close"]')
      await click('[data-test="confirm"]')
      expect(composer.target).toBeNull()
      expect(router.currentRoute.value.fullPath).toBe('/search')
    })
    it('投稿を送っている間は記事へ移らない', async () => {
      vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
      const { composer, open, type, router } = await setup()
      await open(() => composer.openNew())
      await type('本文')
      await body().get('form').trigger('submit')
      await flushPromises()
      await click('[data-test="kind-article"]')
      expect(router.currentRoute.value.path).toBe('/search')
      expect(composer.target).not.toBeNull()
      expect(body().text()).not.toContain(DISCARD)
    })
  })

  it('何も書いていなければ、確かめずに閉じる', async () => {
    const { composer, open } = await setup()
    await open(() => composer.openNew())

    await click('[data-test="close"]')

    expect(composer.target).toBeNull()
    expect(body().text()).not.toContain(DISCARD)
  })

  it('書きかけで閉じると確かめる。キャンセルは残し、破棄すると閉じて次は空', async () => {
    const { composer, type, open, textareaValue } = await setup()
    await open(() => composer.openNew())
    await type('書きかけ')

    await click('[data-test="close"]')
    expect(body().text()).toContain(DISCARD)
    expect(composer.target).not.toBeNull()
    await click('[data-test="cancel"]')
    expect(textareaValue()).toBe('書きかけ')

    await click('[data-test="close"]')
    await click('[data-test="confirm"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openNew())
    expect(textareaValue()).toBe('')
  })

  it('編集は、直していなければ確かめずに閉じ、直していたら確かめる', async () => {
    const { composer, type, open } = await setup()
    await open(() => composer.openEdit(post({ content: 'もとの本文' })))
    await click('[data-test="close"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openEdit(post({ content: 'もとの本文' })))
    await type('直した本文')
    await click('[data-test="close"]')
    expect(body().text()).toContain(DISCARD)
  })

  it('本を付けただけ・外しただけでも、閉じるときに確かめる', async () => {
    const { wrapper, composer, open } = await setup()
    await open(() => composer.openNew())
    wrapper.findComponent(BookPickerDialog).vm.$emit('pick', book)
    await flushPromises()

    await click('[data-test="close"]')
    expect(body().text()).toContain(DISCARD)
    await click('[data-test="confirm"]')

    await open(() => composer.openEdit(post({ book })))
    await click('[data-test="remove-book"]')
    await click('[data-test="close"]')
    expect(composer.target).not.toBeNull()
  })

  it('本の付いた形で開くと本を出し、触らずに閉じるときは確かめない', async () => {
    vi.mocked(postsApi.createPost).mockResolvedValue(post())
    const { composer, type, open } = await setup()
    await open(() => composer.openNew({ book }))
    expect(body().get('[data-test="attached-book"]').text()).toContain(book.title)

    await click('[data-test="close"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openNew({ book }))
    await type('本文')
    await body().get('form').trigger('submit')
    await flushPromises()
    expect(postsApi.createPost).toHaveBeenCalledWith({
      content: '本文',
      bookId: 7,
      requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
    })

    // 次にふつうに開いたときは、本は付いていない
    await open(() => composer.openNew())
    expect(body().find('[data-test="attached-book"]').exists()).toBe(false)
  })

  it('本文と注意書きを入れて開ける。触らずに閉じるときは確かめない', async () => {
    const { composer, open, textareaValue } = await setup()
    await open(() => composer.openNew({ book, content: 'よかった', notice: '見えます' }))

    expect(textareaValue()).toBe('よかった')
    expect(body().get('[data-test="notice"]').text()).toBe('見えます')
    await click('[data-test="close"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openNew())
    expect(textareaValue()).toBe('')
    expect(body().find('[data-test="notice"]').exists()).toBe(false)
  })

  it('送っているあいだは閉じない', async () => {
    vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
    const { composer, type, open } = await setup()
    await open(() => composer.openNew())
    await type('本文')
    await body().get('form').trigger('submit')
    await flushPromises()

    await click('[data-test="close"]')

    expect(composer.target).not.toBeNull()
  })

  it('投稿できたら閉じる', async () => {
    vi.mocked(postsApi.createPost).mockResolvedValue(post())
    const { composer, type, open } = await setup()
    await open(() => composer.openNew())
    await type('本文')

    await body().get('form').trigger('submit')
    await flushPromises()

    expect(composer.target).toBeNull()
  })
})
