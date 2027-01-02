import { config, enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { defineComponent, effectScope, h, type EffectScope } from 'vue'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

vi.mock('@/features/groups/groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/groups/groupsApi')>()),
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))

import BookPickerDialog from '@/features/books/BookPickerDialog.vue'
import { useAuthStore } from '@/features/auth/authStore'
import type { AttachedBook } from '@/features/books/booksApi'
import PostForm from '@/features/posts/PostForm.vue'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { me } from '../../../shared/__tests__/mountScreen'
import { mdiAccountCircle } from '@mdi/js'
import { book } from '../../books/__tests__/fixtures'
import { post, postDetail } from './fixtures'
import { collectPostEvents, mountPart } from './mountPosts'
import { fillEvent } from '../../events/__tests__/fillEvent'
import EventFields from '@/features/events/EventFields.vue'
import { copyDraft, copyFields, COPY_MESSAGE } from '../../events/__tests__/copyFixtures'
import { fillCopyTimes } from '../../events/__tests__/fillCopyTimes'
import { eventInput, eventDetail, eventSummary } from '../../events/__tests__/fixtures'
import {
  approvalGroup,
  choosePlace,
  deferred,
  dismiss,
  enabledConfirmButton,
  openConfirms,
  openGroup,
  placeCombobox,
  theConfirm,
} from './postPlaceHelpers'

vi.mock('@/features/posts/postsApi')

// 動画の API とファイルの確かめは差し替える（jsdom は動画を読めない）。
// まだないファイルでも、ほかのテストが読み込めるように、import はせず、差し替えの中身だけを書く
const videoApi = vi.hoisted(() => ({
  requestVideoUpload: vi.fn<(size: number) => Promise<{ key: string; uploadUrl: string }>>(),
  putVideo:
    vi.fn<
      (
        uploadUrl: string,
        file: File,
        onProgress: (percent: number) => void,
        signal: AbortSignal,
      ) => Promise<void>
    >(),
}))
const videoFile = vi.hoisted(() => ({
  videoFileError: vi.fn<(file: File) => string | null>(),
  videoLengthError: vi.fn<(url: string) => Promise<string | null>>(),
}))
vi.mock('@/features/posts/videoApi', () => videoApi)
vi.mock('@/features/posts/videoFile', () => ({
  ...videoFile,
  VIDEO_TYPE_MESSAGE: 'MP4 の動画を選んでください',
  VIDEO_LIMIT_MESSAGE: '動画は100MB・2分20秒までです',
}))

const POST_FAILED = '投稿に失敗しました。時間をおいて再度お試しください'

describe('PostForm（投稿の入力欄）', () => {
  let scope: EffectScope | undefined

  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(fetchPostableGroups).mockResolvedValue([])
    stubBrowserForVuetify()
  })
  afterEach(() => {
    scope?.stop()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('複製（EV-10）', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-31T00:00:00Z'))
    })
    afterEach(() => vi.useRealTimers())

    async function copied(dropped = false, group = false) {
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup, approvalGroup])
      const draft = copyDraft()
      return mountPart(PostForm, {
        kind: 'event',
        initialEvent: draft.event,
        initialContent: draft.content,
        initialBook: draft.book,
        ...(group ? { initialGroup: openGroup } : {}),
        ...(dropped ? { initialDropped: draft.dropped } : {}),
      })
    }

    it.each([false, true])(
      '日時だけを入れると、写した値で新規作成する（グループ=%s）',
      async (group) => {
        vi.mocked(postsApi.createPost).mockResolvedValue(
          post({ type: 'event', event: eventSummary() }),
        )
        const { wrapper } = await copied(false, group)
        await fillCopyTimes(wrapper)
        await wrapper.get('form').trigger('submit')
        await flushPromises()
        expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith({
          content: '写した説明',
          bookId: book.id,
          media: undefined,
          groupId: group ? openGroup.id : undefined,
          requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
          event: {
            title: '写した読書会',
            locationType: 'online',
            onlineUrl: 'https://meet.example/copy',
            capacity: 8,
            startsAt: '2027-01-10T14:00:00+09:00',
            endsAt: '2027-01-10T16:00:00+09:00',
            deadlineAt: '2027-01-09T23:55:00+09:00',
          },
        })
        expect(postsApi.updatePost).not.toHaveBeenCalled()
        expect(postsApi.uploadImage).not.toHaveBeenCalled()
      },
    )

    it('日時なしでは3つの誤りだけを各欄の下に出し、開始へフォーカスする', async () => {
      const { wrapper } = await copied()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      const messages = wrapper
        .findAll('.event-fields .error, .event-fields .v-messages__message')
        .map((node) => node.text())
      expect(messages).toEqual([
        '開始日時を入力してください',
        '終了日時を入力してください',
        '締め切りを入力してください',
      ])
      for (const [name, message] of [
        ['startsAt', '開始日時を入力してください'],
        ['endsAt', '終了日時を入力してください'],
        ['deadlineAt', '締め切りを入力してください'],
      ]) {
        expect(
          wrapper.get(`input[name="event.${name}"]`).element.closest('.when')?.textContent,
        ).toContain(message)
      }
      expect(document.activeElement).toBe(wrapper.get('input[name="event.startsAt"]').element)
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })

    it('開始から終了日と締め切りを自動入力し、過去の開始は新規作成の規則で断る', async () => {
      const { wrapper } = await copied()
      const fields = wrapper.getComponent(EventFields)
      await fields.get('input[name="event.startsAt"]').setValue('2026-12-30')
      const times = fields.findAllComponents({ name: 'VSelect' })
      await times[0]!.setValue('14')
      await times[1]!.setValue('00')
      expect(fields.get<HTMLInputElement>('input[name="event.endsAt"]').element.value).toBe(
        '2026-12-30',
      )
      expect(fields.get<HTMLInputElement>('input[name="event.deadlineAt"]').element.value).toBe(
        '2026-12-30',
      )
      expect(times[4]!.get('.v-select__selection').text()).toBe('14')
      expect(times[5]!.get('.v-select__selection').text()).toBe('00')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.text()).toContain('開始日時は今より後にしてください')
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })

    it.each(['「戻る」', 'Esc', '外を押す'] as const)(
      '案内があれば検証後に確認し、%s は送らず投稿ボタンへ戻る',
      async (how) => {
        const stubs = config.global.stubs
        onTestFinished(() => {
          config.global.stubs = stubs
        })
        if (how === '外を押す') config.global.stubs = { ...stubs, transition: false }
        const { wrapper } = await copied(true)
        expect(wrapper.get('[data-test="place-dropped"]').text()).toBe(COPY_MESSAGE)
        await wrapper.get('form').trigger('submit')
        await flushPromises()
        expect(openConfirms()).toHaveLength(0)
        expect(postsApi.createPost).not.toHaveBeenCalled()
        await fillCopyTimes(wrapper)
        await wrapper.get('form').trigger('submit')
        await flushPromises()
        expect(theConfirm().text()).toContain(
          '「元の読書会」のメンバーではなくなったため、グループには投稿できません。自分のタイムラインに投稿すると、ログインしている人全員に公開されます。投稿しますか？',
        )
        expect(postsApi.createPost).not.toHaveBeenCalled()
        ;(theConfirm().get('[data-test="cancel"]').element as HTMLElement).focus()
        await dismiss(how)
        expect(postsApi.createPost).not.toHaveBeenCalled()
        expect(document.activeElement).toBe(wrapper.get('button[type="submit"]').element)
        vi.mocked(postsApi.createPost).mockResolvedValue(post())
        await wrapper.get('form').trigger('submit')
        await flushPromises()
        const confirm = await enabledConfirmButton()
        await confirm.trigger('click')
        await confirm.trigger('click')
        await flushPromises()
        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        expect(vi.mocked(postsApi.createPost).mock.calls[0]![0].groupId).toBeUndefined()
        expect(postsApi.updatePost).not.toHaveBeenCalled()
      },
    )

    it('グループを選び直せば確認せず、そのグループへ送る', async () => {
      vi.mocked(postsApi.createPost).mockResolvedValue(post())
      const { wrapper } = await copied(true)
      await fillCopyTimes(wrapper)
      await choosePlace(wrapper, approvalGroup.name)
      expect(wrapper.find('[data-test="place-dropped"]').exists()).toBe(false)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(openConfirms()).toHaveLength(0)
      expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ groupId: approvalGroup.id }),
      )
    })

    it('会場の複製も日時だけ入れれば、URL を送らず会場で作る', async () => {
      vi.mocked(postsApi.createPost).mockResolvedValue(post())
      const { wrapper } = await mountPart(PostForm, {
        kind: 'event',
        initialContent: '会場の説明',
        initialEvent: copyFields({ locationType: 'venue', venue: '渋谷のカフェ', onlineUrl: '' }),
      })
      await fillCopyTimes(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          content: '会場の説明',
          event: expect.objectContaining({
            title: '写した読書会',
            venue: '渋谷のカフェ',
            capacity: 8,
          }),
        }),
      )
      expect(vi.mocked(postsApi.createPost).mock.calls[0]![0].event).not.toHaveProperty('onlineUrl')
    })
  })

  describe('グループに固定する入力欄（#111）', () => {
    it('tools の名前付き slot を本の右へ出し、押しても投稿しない', async () => {
      const host = defineComponent(
        () => () =>
          h(
            PostForm,
            { fixedGroup: openGroup },
            {
              tools: () => h('button', { type: 'button', 'data-test': 'extra-tool' }, '追加の道具'),
            },
          ),
      )
      const { wrapper } = await mountPart(host)
      const tool = wrapper.get('[data-test="extra-tool"]')
      expect(tool.element.closest('.tools')).not.toBeNull()
      expect(
        wrapper.get('[data-test="attach-book"]').element.compareDocumentPosition(tool.element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      await tool.trigger('click')
      await flushPromises()
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })
    it.each([openGroup, approvalGroup])(
      '$joinPolicy：場所の候補を読まず、例の文と見える人を出す',
      async (fixedGroup) => {
        const { wrapper, textarea } = await setup({ fixedGroup })
        expect(fetchPostableGroups).not.toHaveBeenCalled()
        expect(wrapper.findComponent({ name: 'PostPlaceField' }).exists()).toBe(false)
        expect(textarea.attributes('placeholder')).toBe(`${fixedGroup.name}に投稿`)
        expect(textarea.attributes('aria-label')).toBe('本文')
        const hint = wrapper.get('[data-test="fixed-place-hint"]')
        expect(hint.text()).toBe(
          fixedGroup.joinPolicy === 'open'
            ? 'ログインしている人全員が見られます'
            : 'このグループのメンバーだけが見られます',
        )
        expect(hint.attributes('id')).toBeTruthy()
        expect(textarea.attributes('aria-describedby')?.split(' ')).toContain(hint.attributes('id'))
      },
    )
    it('HTML を含む名前は例の文にも文字のまま出す', async () => {
      const { wrapper, textarea } = await setup({
        fixedGroup: { ...openGroup, name: '<b>読書</b>' },
      })
      expect(textarea.attributes('placeholder')).toBe('<b>読書</b>に投稿')
      expect(wrapper.find('b').exists()).toBe(false)
    })
    it.each([openGroup, approvalGroup])(
      '$id：毎回同じグループへ送り、成功したら本文・本・画像を空にする',
      async (fixedGroup) => {
        vi.mocked(postsApi.createPost).mockResolvedValue(post({ group: fixedGroup }))
        vi.mocked(postsApi.uploadImage).mockResolvedValue({
          key: 'tmp/a',
          url: 'https://example.com/a.webp',
        })
        const { wrapper, textarea, submit, pick, pickFiles } = await setup({ fixedGroup })
        await textarea.setValue('本文')
        await pick()
        await pickFiles(new File(['a'], 'a.jpg', { type: 'image/jpeg' }))
        await submit()
        expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ groupId: fixedGroup.id, bookId: book.id, media: ['tmp/a'] }),
        )
        expect((textarea.element as HTMLTextAreaElement).value).toBe('')
        expect(wrapper.find('[data-test="attached-book"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="attached-image"]').exists()).toBe(false)
        await textarea.setValue('次の本文')
        await submit()
        expect(vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input.groupId)).toEqual([
          fixedGroup.id,
          fixedGroup.id,
        ])
        expect(fetchPostableGroups).not.toHaveBeenCalled()
      },
    )
    it('409 のあとも文・本・画像と groupId を残し、refused は1回。自動で再送しない', async () => {
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
      )
      vi.mocked(postsApi.uploadImage).mockResolvedValue({
        key: 'tmp/a',
        url: 'https://example.com/a.webp',
      })
      const { wrapper, textarea, submit, pick, pickFiles } = await setup({
        fixedGroup: approvalGroup,
      })
      await textarea.setValue('消さない本文')
      await pick()
      await pickFiles(new File(['a'], 'a.jpg', { type: 'image/jpeg' }))
      await submit()
      expect(wrapper.get('.v-alert').text()).toBe('このグループには投稿できません')
      expect((textarea.element as HTMLTextAreaElement).value).toBe('消さない本文')
      expect(wrapper.get('[data-test="attached-book"]').text()).toContain(book.title)
      expect(wrapper.get('[data-test="attached-image"] img').attributes('src')).toBe(
        'https://example.com/a.webp',
      )
      expect(wrapper.emitted('refused')).toHaveLength(1)
      expect(postsApi.createPost).toHaveBeenCalledTimes(1)
      expect(fetchPostableGroups).not.toHaveBeenCalled()
      await flushPromises()
      expect(postsApi.createPost).toHaveBeenCalledTimes(1)
      await submit()
      const calls = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
      expect(calls).toHaveLength(2)
      expect(calls.map((input) => input.groupId)).toEqual([8, 8])
      expect(calls[1]!.requestKey).toBe(calls[0]!.requestKey)
      expect(calls[1]).toMatchObject({ bookId: book.id, media: ['tmp/a'] })
    })
    it.each([
      new ApiError(409, 'USER_CHANGED', '人が替わりました'),
      new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください'),
      new ApiError(500, 'INTERNAL_ERROR', '失敗'),
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    ])('$code は refused を知らせず、文と groupId を残す', async (error) => {
      vi.mocked(postsApi.createPost).mockRejectedValue(error)
      const { wrapper, textarea, submit } = await setup({ fixedGroup: openGroup })
      await textarea.setValue('書きかけ')
      await submit()
      expect(wrapper.emitted('refused')).toBeUndefined()
      expect((textarea.element as HTMLTextAreaElement).value).toBe('書きかけ')
      expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ groupId: 5 }),
      )
      expect(fetchPostableGroups).not.toHaveBeenCalled()
    })
    it('失敗のあと同じ内容を送り直すと、固定先と requestKey は変わらない', async () => {
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { textarea, submit } = await setup({ fixedGroup: openGroup })
      await textarea.setValue('同じ本文')
      await submit()
      await submit()
      const calls = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
      expect(calls.map((input) => input.groupId)).toEqual([5, 5])
      expect(calls[1]!.requestKey).toBe(calls[0]!.requestKey)
    })
  })

  // グループのページが後ろで開いていれば、読み直せるように（#114 の 8・実装②）
  describe('固定の欄でない欄が断られたら、グループの id を知らせる（#114）', () => {
    const refusal = () => new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません')

    // まだないファイルなので、ここで読む
    async function listen() {
      const modulePath = '../../groups/groupEvents'
      const { onGroupRefused } = (await import(/* @vite-ignore */ modulePath)) as {
        onGroupRefused: (listener: (id: number) => void) => void
      }
      const refused = vi.fn<(id: number) => void>()
      scope = effectScope()
      scope.run(() => onGroupRefused(refused))
      return refused
    }

    beforeEach(() => {
      vi.mocked(postsApi.createPost).mockRejectedValue(refusal())
    })

    it('「＋」で開いた欄：断られたグループの id を1回だけ。場所の読み直しで外れても同じ', async () => {
      const refused = await listen()
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup])
      const { textarea, submit } = await setup({ initialGroup: openGroup })
      vi.mocked(fetchPostableGroups).mockResolvedValue([]) // もう候補にない
      await textarea.setValue('本文')

      await submit()

      expect(refused).toHaveBeenCalledExactlyOnceWith(openGroup.id)
      expect((textarea.element as HTMLTextAreaElement).value).toBe('本文')
      expect(postsApi.createPost).toHaveBeenCalledTimes(1)
    })

    it('出す場所で選んだグループの id を知らせる。投稿の知らせは出さない', async () => {
      const refused = await listen()
      const { events, scope: posts } = collectPostEvents()
      onTestFinished(() => posts.stop())
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup, approvalGroup])
      const { wrapper, textarea, submit } = await setup()
      await choosePlace(wrapper, approvalGroup.name)
      await textarea.setValue('本文')

      await submit()

      expect(refused).toHaveBeenCalledExactlyOnceWith(approvalGroup.id)
      expect(events).toEqual([])
    })

    it('「イベントを開く」の欄も知らせる', async () => {
      vi.useFakeTimers({ toFake: ['Date'] }) // 開催日は、この日より先にする
      vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
      onTestFinished(() => void vi.useRealTimers())
      const refused = await listen()
      vi.mocked(fetchPostableGroups).mockResolvedValue([approvalGroup])
      const { wrapper, textarea, submit } = await setup({
        initialGroup: approvalGroup,
        kind: 'event',
      })
      await textarea.setValue('説明')
      await fillEvent(wrapper.getComponent({ name: 'EventFields' }))

      await submit()

      expect(postsApi.createPost).toHaveBeenCalledTimes(1)
      expect(refused).toHaveBeenCalledExactlyOnceWith(approvalGroup.id)
    })

    it.each([
      new ApiError(409, 'USER_CHANGED', '人が替わりました'),
      new ApiError(500, 'INTERNAL_ERROR', '失敗'),
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    ])('$code では知らせない', async (error) => {
      vi.mocked(postsApi.createPost).mockRejectedValue(error)
      const refused = await listen()
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup])
      const { textarea, submit } = await setup({ initialGroup: openGroup })
      await textarea.setValue('本文')

      await submit()

      expect(postsApi.createPost).toHaveBeenCalledTimes(1)
      expect(refused).not.toHaveBeenCalled()
    })

    it('固定の欄は今の refused のままで、知らせない', async () => {
      const refused = await listen()
      const { wrapper, textarea, submit } = await setup({ fixedGroup: openGroup })
      await textarea.setValue('本文')

      await submit()

      expect(wrapper.emitted('refused')).toHaveLength(1)
      expect(refused).not.toHaveBeenCalled()
    })
  })

  describe('出す場所（#103）', () => {
    beforeEach(() => {
      vi.mocked(fetchPostableGroups).mockResolvedValue([openGroup, approvalGroup])
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
    })
    afterEach(() => vi.useRealTimers())

    it.each(['normal', 'event'] as const)(
      '%s：注意の下・本文の上に出す場所を出す',
      async (kind) => {
        const { wrapper, textarea } = await setup({ kind, notice: '投稿はほかの人にも見えます' })
        const place = placeCombobox(wrapper)
        expect(
          wrapper.get('[data-test="notice"]').element.compareDocumentPosition(place.element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        expect(
          place.element.compareDocumentPosition(textarea.element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        expect(place.element.closest('.tools')).toBeNull()
      },
    )

    it.each(['normal', 'event'] as const)('%s：選んだ場所を groupId にして送る', async (kind) => {
      vi.mocked(postsApi.createPost).mockResolvedValue(post({ group: approvalGroup }))
      const { wrapper, textarea, submit, pinia } = await setup({ kind })
      await choosePlace(wrapper, approvalGroup.name)
      await textarea.setValue('書いた本文')
      if (kind === 'event') await fillEvent(wrapper.getComponent({ name: 'EventFields' }))
      await submit()
      expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith({
        content: '書いた本文',
        groupId: approvalGroup.id,
        ...(kind === 'event' && { event: eventInput() }),
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(useSnackbarStore(pinia).message).toBe(`${approvalGroup.name}に投稿しました`)
      expect(wrapper.get('.v-select__selection').text()).toBe('自分のタイムライン')
    })

    it('外に送ると groupId は JSON に入らず、ふつうの成功の文を出す', async () => {
      vi.mocked(postsApi.createPost).mockResolvedValue(post())
      const { textarea, submit, pinia } = await setup()
      await textarea.setValue('本文')
      await submit()
      expect(JSON.parse(JSON.stringify(vi.mocked(postsApi.createPost).mock.calls[0]?.[0]))).toEqual(
        { content: '本文', requestKey: expect.stringMatching(/^[0-9a-f]{32}$/) },
      )
      expect(useSnackbarStore(pinia).message).toBe('投稿しました')
    })

    it('成功の文は送った場所でなく返事の group を使い、初期の場所に戻す', async () => {
      vi.mocked(postsApi.createPost).mockResolvedValue(
        post({ group: { ...approvalGroup, name: '返事の名前' } }),
      )
      const { wrapper, textarea, submit, pinia } = await setup({ initialGroup: openGroup })
      expect(wrapper.get('.v-select__selection').text()).toContain(openGroup.name)
      await choosePlace(wrapper, approvalGroup.name)
      await textarea.setValue('本文')
      await submit()
      expect(useSnackbarStore(pinia).message).toBe('返事の名前に投稿しました')
      expect(wrapper.get('.v-select__selection').text()).toContain(openGroup.name)
    })

    it('送信中は場所を押せず、二重に送らない', async () => {
      const pending = deferred<postsApi.Post>()
      vi.mocked(postsApi.createPost).mockReturnValue(pending.promise)
      const { wrapper, textarea, submit, button } = await setup()
      await textarea.setValue('本文')
      await choosePlace(wrapper, openGroup.name)
      await submit()
      expect(placeCombobox(wrapper).attributes('disabled')).toBeDefined()
      expect(button.attributes('disabled')).toBeDefined()
      await submit()
      expect(postsApi.createPost).toHaveBeenCalledTimes(1)
      pending.resolve(post({ group: openGroup }))
      await flushPromises()
    })

    it('場所だけの変更は dirty に入れない', async () => {
      const { wrapper, dirty } = await setup()
      await choosePlace(wrapper, openGroup.name)
      expect(dirty()).toBe(false)
    })

    it('同内容で送り直すと同じ番号、場所だけ変えると別の番号', async () => {
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper, textarea, submit } = await setup()
      await textarea.setValue('同じ本文')
      await choosePlace(wrapper, openGroup.name)
      await submit()
      await submit()
      await choosePlace(wrapper, approvalGroup.name)
      await submit()
      const calls = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
      expect(calls).toHaveLength(3)
      expect(calls.map((input) => input.groupId)).toEqual([5, 5, 8])
      expect(calls[0]!.requestKey).toMatch(/^[0-9a-f]{32}$/)
      expect(calls[1]!.requestKey).toBe(calls[0]!.requestKey)
      expect(calls[2]!.requestKey).not.toBe(calls[1]!.requestKey)
    })

    it.each([
      new ApiError(
        409,
        'USER_CHANGED',
        '別のアカウントに切り替わっています。ページを読み込み直してください',
      ),
      new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', {
        content: '本文を確認してください',
      }),
      new ApiError(500, 'INTERNAL_ERROR', POST_FAILED),
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    ])('NOT_GROUP_MEMBER 以外の $code では読み直さず場所を残す', async (error) => {
      vi.mocked(postsApi.createPost).mockRejectedValue(error)
      const { wrapper, textarea, submit } = await setup({ initialGroup: openGroup })
      await textarea.setValue('書きかけ')
      await submit()
      expect(fetchPostableGroups).toHaveBeenCalledTimes(1)
      expect(wrapper.get('.v-select__selection').text()).toContain(openGroup.name)
      expect((textarea.element as HTMLTextAreaElement).value).toBe('書きかけ')
      expect(wrapper.emitted('done')).toBeUndefined()
    })

    it.each(['normal', 'event'] as const)(
      '%s の編集は部品を出さず、候補も読まず groupId も送らない',
      async (kind) => {
        vi.mocked(postsApi.updatePost).mockResolvedValue(post())
        const { wrapper, submit } = await setup({
          post: postDetail({
            group: openGroup,
            ...(kind === 'event' && {
              type: 'event',
              event: eventDetail({ onlineUrl: 'https://meet.example/reading' }),
            }),
          }),
        })
        expect(wrapper.findComponent({ name: 'PostPlaceField' }).exists()).toBe(false)
        expect(fetchPostableGroups).not.toHaveBeenCalled()
        await submit()
        expect(postsApi.updatePost).toHaveBeenCalledTimes(1)
        expect(vi.mocked(postsApi.updatePost).mock.calls[0]?.[1]).not.toHaveProperty('groupId')
      },
    )

    it.each([{ remaining: [] }, { remaining: [approvalGroup] }])(
      '409 NOT_GROUP_MEMBER：全入力を残し、候補の返事まで押せず、自動再送しない（残り=$remaining）',
      async ({ remaining }) => {
        const pending = deferred<GroupOption[]>()
        vi.mocked(fetchPostableGroups)
          .mockResolvedValueOnce([openGroup])
          .mockReturnValueOnce(pending.promise)
        vi.mocked(postsApi.uploadImage).mockResolvedValue({
          key: 'tmp/1/photo.webp',
          url: 'https://example.com/photo.webp',
        })
        vi.mocked(postsApi.createPost).mockRejectedValueOnce(
          new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
        )
        const { wrapper, textarea, submit, button, pickFiles, sources, attached } = await setup({
          kind: 'event',
          initialBook: book,
        })
        await choosePlace(wrapper, openGroup.name)
        await textarea.setValue('グループだけへの説明')
        await fillEvent(wrapper.getComponent({ name: 'EventFields' }))
        await pickFiles(new File(['image'], 'photo.jpg', { type: 'image/jpeg' }))
        const eventInputs = () =>
          wrapper.findAll<HTMLInputElement>('input[name^="event."]').map((input) => ({
            name: input.attributes('name'),
            value: input.element.value,
            checked: input.element.checked,
          }))
        const times = () =>
          wrapper
            .getComponent({ name: 'EventFields' })
            .findAll('.v-select__selection')
            .map((select) => select.text())
        const before = { inputs: eventInputs(), times: times() }
        await submit()
        expect(fetchPostableGroups).toHaveBeenCalledTimes(2)
        expect(button.attributes('disabled')).toBeDefined()
        expect(placeCombobox(wrapper).attributes('disabled')).toBeDefined()
        await submit()
        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        pending.resolve(remaining)
        await flushPromises()
        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        expect(wrapper.get('.v-alert').text()).toBe('このグループには投稿できません')
        expect(wrapper.findAll('.v-alert')).toHaveLength(1)
        expect((textarea.element as HTMLTextAreaElement).value).toBe('グループだけへの説明')
        expect(attached().text()).toContain(book.title)
        expect(sources()).toEqual(['https://example.com/photo.webp'])
        expect({ inputs: eventInputs(), times: times() }).toEqual(before)
        expect(wrapper.get('.v-select__selection').text()).toBe('自分のタイムライン')
        expect(wrapper.get('[data-test="place-dropped"]').text()).toBe(
          '「自分のタイムライン」に戻しました。ログインしている人全員が見られます',
        )
        expect(button.attributes('disabled')).toBeUndefined()
        expect(wrapper.emitted('done')).toBeUndefined()
        // 本人が押し直し、確認で「投稿する」を選んで初めて外へ送る。入力と番号も確認する。
        vi.mocked(postsApi.createPost).mockResolvedValueOnce(post())
        await submit()
        theConfirm()
        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        await (await enabledConfirmButton()).trigger('click')
        await flushPromises()
        expect(postsApi.createPost).toHaveBeenCalledTimes(2)
        const [first, second] = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
        expect(first).toMatchObject({ groupId: openGroup.id })
        expect(JSON.parse(JSON.stringify(second))).toEqual({
          content: 'グループだけへの説明',
          bookId: book.id,
          media: ['tmp/1/photo.webp'],
          event: eventInput(),
          requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
        })
        expect(second!.requestKey).not.toBe(first!.requestKey)
        expect(wrapper.find('[data-test="place-dropped"]').exists()).toBe(false)
      },
    )

    it('409 のあとの候補の読み込みが失敗しても、元の409を1回出し自動再送しない', async () => {
      vi.mocked(fetchPostableGroups)
        .mockResolvedValueOnce([openGroup])
        .mockRejectedValueOnce(new Error('offline'))
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
      )
      const { wrapper, textarea, submit, button } = await setup({ initialGroup: openGroup })
      await textarea.setValue('書きかけ')
      await submit()
      expect(fetchPostableGroups).toHaveBeenCalledTimes(2)
      expect(postsApi.createPost).toHaveBeenCalledTimes(1)
      expect(wrapper.get('.v-alert').text()).toBe('このグループには投稿できません')
      expect(wrapper.text()).toContain('グループを読み込めませんでした')
      expect(wrapper.get('.v-select__selection').text()).toContain(openGroup.name)
      expect(button.attributes('disabled')).toBeUndefined()
    })

    it.each(['normal', 'event'] as const)(
      '%s：409 後の読み直しが失敗しても、押し直す投稿は元のグループへ送る',
      async (kind) => {
        vi.mocked(fetchPostableGroups)
          .mockResolvedValueOnce([openGroup])
          .mockRejectedValue(new Error('offline'))
        vi.mocked(postsApi.createPost).mockRejectedValue(
          new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
        )
        const { wrapper, textarea, submit } = await setup({ kind })
        await choosePlace(wrapper, openGroup.name)
        await textarea.setValue('グループだけに見せる書きかけ')
        if (kind === 'event') await fillEvent(wrapper.getComponent({ name: 'EventFields' }))
        await submit()
        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        expect(wrapper.get('.v-select__selection').text()).toContain(openGroup.name)
        expect(wrapper.text()).toContain('グループを読み込めませんでした')
        expect(wrapper.find('[data-test="place-dropped"]').exists()).toBe(false)
        await submit()
        expect(postsApi.createPost).toHaveBeenCalledTimes(2)
        const inputs = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
        expect(inputs.map((input) => input.groupId)).toEqual([openGroup.id, openGroup.id])
        expect(inputs[1]).toEqual(inputs[0])
        expect(inputs[1]?.requestKey).toMatch(/^[0-9a-f]{32}$/)
        expect((textarea.element as HTMLTextAreaElement).value).toBe('グループだけに見せる書きかけ')
        expect(wrapper.get('.v-alert').text()).toBe('このグループには投稿できません')
        expect(wrapper.emitted('done')).toBeUndefined()
        expect(fetchPostableGroups).toHaveBeenCalledTimes(3)
      },
    )

    describe('出す場所が戻ったあとの、投稿の前の確認（5.7）', () => {
      const TEXT = 'グループだけに見せる文'
      const notMember = () =>
        new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません')
      const offline = () => new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE)
      const question = (name: string) =>
        `「${name}」のメンバーではなくなったため、グループには投稿できません。自分のタイムラインに投稿すると、ログインしている人全員に公開されます。投稿しますか？`
      const outside = (kind: Kind) => ({
        content: TEXT,
        ...(kind === 'event' && { event: eventInput() }),
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })

      type Kind = 'normal' | 'event'
      // 戻る道は3つ：409 のあとの読み直し・はじめの読み込み・「もう一度読み込む」
      type Way = '409' | 'first' | 'button'
      const WAY_NAMES = {
        '409': '409 のあとの読み直し',
        first: 'はじめの読み込み',
        button: '「もう一度読み込む」',
      }
      const KINDS = ['normal', 'event'] as const

      // 本文（とイベントの項目）を入れて、出す場所が「自分のタイムライン」に戻った状態にする。
      // sends() は、そのあとで送ったもの
      async function drop(
        way: Way,
        {
          kind = 'normal',
          group = openGroup,
          props = {},
        }: { kind?: Kind; group?: GroupOption; props?: Record<string, unknown> } = {},
      ) {
        const load = vi.mocked(fetchPostableGroups)
        load.mockResolvedValue([openGroup, approvalGroup].filter((item) => item.id !== group.id))
        vi.mocked(postsApi.createPost).mockResolvedValue(post())
        if (way === '409') {
          load.mockResolvedValueOnce([openGroup, approvalGroup])
          vi.mocked(postsApi.createPost).mockRejectedValueOnce(notMember())
        }
        if (way === 'button') load.mockRejectedValueOnce(new Error('offline'))
        const mounted = await setup({
          kind,
          ...(way !== '409' && { initialGroup: group }),
          ...props,
        })
        const { wrapper, textarea, submit } = mounted
        if (way === '409') await choosePlace(wrapper, group.name)
        await textarea.setValue(TEXT)
        if (kind === 'event') await fillEvent(wrapper.getComponent({ name: 'EventFields' }))
        if (way === '409') await submit()
        if (way === 'button') {
          await wrapper.get('[data-test="reload-places"]').trigger('click')
          await flushPromises()
        }
        const line = () => wrapper.find('[data-test="place-dropped"]')
        expect(line().exists()).toBe(true)
        const before = vi.mocked(postsApi.createPost).mock.calls.length
        const sends = () =>
          vi
            .mocked(postsApi.createPost)
            .mock.calls.slice(before)
            .map(([input]) => JSON.parse(JSON.stringify(input)))
        return { ...mounted, line, sends }
      }

      async function answerYes() {
        await (await enabledConfirmButton()).trigger('click')
        await flushPromises()
      }

      it.each(
        KINDS.flatMap((kind) =>
          (['409', 'first', 'button'] as const).map((way) => ({
            kind,
            way,
            name: WAY_NAMES[way],
            group: way === 'button' ? approvalGroup : openGroup,
          })),
        ),
      )(
        '$kind（戻り方=$name）：戻ったあとに「投稿する」を押すと、確認を出すだけで送らない',
        async ({ kind, way, group }) => {
          const { submit, line, sends } = await drop(way, { kind, group })
          const shown = line().text()
          await submit()
          const confirm = theConfirm()
          expect(confirm.get('.v-card-text').text()).toBe(question(group.name))
          const yes = confirm.get('[data-test="confirm"]')
          expect(yes.text()).toBe('投稿する')
          expect(yes.classes()).not.toContain('bg-error')
          expect(confirm.get('[data-test="cancel"]').text()).toBe('戻る')
          expect(sends()).toEqual([])
          expect(line().text()).toBe(shown)
        },
      )

      it.each(KINDS)(
        '%s：確認の「投稿する」は、開いてから400msまで押せず、続けて押しても送らない',
        async (kind) => {
          const { submit, sends } = await drop('first', { kind })
          vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
          onTestFinished(() => void vi.useRealTimers())
          await submit()
          const yes = theConfirm().get<HTMLButtonElement>('[data-test="confirm"]')

          for (const wait of [0, 399]) {
            vi.advanceTimersByTime(wait)
            await flushPromises()
            expect(yes.element.disabled).toBe(true)
            yes.element.click()
            await flushPromises()
            expect(openConfirms()).toHaveLength(1)
            expect(sends()).toEqual([])
          }

          vi.advanceTimersByTime(1)
          await flushPromises()
          expect(yes.element.disabled).toBe(false)
          await answerYes()
          expect(sends()).toEqual([outside(kind)])
        },
      )

      it('戻るたびに、そのとき外れたグループの名前で確かめる', async () => {
        const { wrapper, submit, line, sends } = await drop('409')
        vi.mocked(fetchPostableGroups).mockResolvedValue([])
        await choosePlace(wrapper, approvalGroup.name)
        vi.mocked(postsApi.createPost).mockRejectedValueOnce(notMember())
        await submit()
        expect(line().exists()).toBe(true)
        expect(sends()).toHaveLength(1)
        await submit()
        expect(theConfirm().get('.v-card-text').text()).toBe(question(approvalGroup.name))
        expect(sends()).toHaveLength(1)
      })

      it.each(KINDS)(
        '%s：確認の「投稿する」で閉じて、groupId なしで1回だけ送り、1行を消す',
        async (kind) => {
          const { wrapper, submit, line, sends } = await drop('first', { kind })
          await submit()
          await answerYes()
          expect(openConfirms()).toHaveLength(0)
          expect(sends()).toEqual([outside(kind)])
          expect(line().exists()).toBe(false)
          expect(wrapper.emitted('done')).toHaveLength(1)
        },
      )

      it('確認を経て投稿できたあとの、次の投稿では確認を出さない', async () => {
        const { textarea, submit, line, sends } = await drop('409')
        await submit()
        await answerYes()
        expect(line().exists()).toBe(false)
        await textarea.setValue('次の投稿')
        await submit()
        expect(openConfirms()).toHaveLength(0)
        expect(sends()).toHaveLength(2)
        expect(sends()[1]).toMatchObject({ content: '次の投稿' })
      })

      it.each(KINDS)('%s：確認の「投稿する」を続けて押しても、送るのは1回', async (kind) => {
        const { submit, sends } = await drop('first', { kind })
        const pending = deferred<postsApi.Post>()
        vi.mocked(postsApi.createPost).mockReturnValue(pending.promise)
        await submit()
        const yes = (await enabledConfirmButton()).element
        // 画面が描き直される前の2回目
        yes.click()
        yes.click()
        await flushPromises()
        // 送っている間にフォームを送り直しても、確認も送信も増えない
        await submit()
        expect(openConfirms()).toHaveLength(0)
        expect(sends()).toHaveLength(1)
        pending.resolve(post())
        await flushPromises()
      })

      it.each(KINDS)(
        '%s：確認のあとに送れなければ文と1行が残り、次に押すとまた確認する',
        async (kind) => {
          const { wrapper, textarea, submit, line, sends } = await drop('first', { kind })
          const shown = line().text()
          vi.mocked(postsApi.createPost).mockRejectedValue(offline())
          await submit()
          await answerYes()
          expect(wrapper.get('.v-alert').text()).toBe(NETWORK_ERROR_MESSAGE)
          expect((textarea.element as HTMLTextAreaElement).value).toBe(TEXT)
          expect(line().text()).toBe(shown)
          await submit()
          theConfirm()
          expect(sends()).toHaveLength(1)
          await answerYes()
          expect(sends()).toEqual([outside(kind), outside(kind)])
          expect(sends()[1]).toEqual(sends()[0])
        },
      )

      it.each(
        KINDS.flatMap((kind) =>
          (['「戻る」', 'Esc', '外を押す'] as const).map((how) => ({ kind, how })),
        ),
      )(
        '$kind（やめ方=$how）：確認をやめると何も送らず、入力が残り、フォーカスが「投稿する」に戻る',
        async ({ kind, how }) => {
          // transition を差し替えたままだと、Vuetify が暗い所（外）を押されたと分からないので、本物にする
          const stubs = config.global.stubs
          onTestFinished(() => {
            config.global.stubs = stubs
          })
          if (how === '外を押す') config.global.stubs = { ...stubs, transition: false }
          vi.mocked(postsApi.uploadImage).mockResolvedValue({
            key: 'tmp/1/photo.webp',
            url: 'https://example.com/photo.webp',
          })
          const mounted = await drop('409', { kind, props: { initialBook: book } })
          const { wrapper, textarea, button, submit, line, sends } = mounted
          const { pickFiles, sources, attached } = mounted
          await pickFiles(new File(['image'], 'photo.jpg', { type: 'image/jpeg' }))
          const state = () => ({
            text: (textarea.element as HTMLTextAreaElement).value,
            book: attached().text(),
            images: sources(),
            events: wrapper.findAll<HTMLInputElement>('input[name^="event."]').map((input) => ({
              name: input.attributes('name'),
              value: input.element.value,
              checked: input.element.checked,
            })),
            selections: wrapper.findAll('.v-select__selection').map((select) => select.text()),
            line: line().text(),
          })
          const before = state()
          // 利用者がボタンを押したときは、ボタンにフォーカスがある
          const send = button.element as HTMLButtonElement
          send.focus()
          await submit()
          const back = theConfirm().get('[data-test="cancel"]').element as HTMLButtonElement
          back.focus()
          expect(document.activeElement).toBe(back)
          await dismiss(how)
          expect(openConfirms()).toHaveLength(0)
          expect(sends()).toEqual([])
          expect(state()).toEqual(before)
          expect(wrapper.emitted('done')).toBeUndefined()
          expect(document.activeElement).toBe(send)
          // やめただけなので、次に押すとまた確認する
          await submit()
          theConfirm()
          expect(sends()).toEqual([])
        },
      )

      it('入力欄が2つあっても、押したほうの確認だけが出て、その欄の文を送る', async () => {
        vi.mocked(fetchPostableGroups).mockResolvedValue([])
        vi.mocked(postsApi.createPost).mockResolvedValue(post())
        const top = await setup({ initialGroup: openGroup })
        const modal = await setup({ initialGroup: approvalGroup })
        await top.textarea.setValue('上の欄の文')
        await modal.textarea.setValue('モーダルの文')
        await modal.submit()
        expect(theConfirm().get('.v-card-text').text()).toBe(question(approvalGroup.name))
        expect(postsApi.createPost).not.toHaveBeenCalled()
        await answerYes()
        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        expect(vi.mocked(postsApi.createPost).mock.calls[0]?.[0].content).toBe('モーダルの文')
        expect((top.textarea.element as HTMLTextAreaElement).value).toBe('上の欄の文')
        await top.submit()
        expect(theConfirm().get('.v-card-text').text()).toBe(question(openGroup.name))
        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
      })

      // 誤りがある間は、今と同じ誤りだけ。直してから押すと確認が出る
      it.each(
        KINDS.flatMap((kind) =>
          (['空の本文', '281文字', '画像を送っている間'] as const).map((wrong) => ({
            kind,
            wrong,
          })),
        ),
      )('$kind（誤り=$wrong）：確認を出さず、直すと確認する', async ({ kind, wrong }) => {
        const upload = deferred<{ key: string; url: string }>()
        vi.mocked(postsApi.uploadImage).mockReturnValue(upload.promise)
        const { textarea, button, submit, remaining, pickFiles, sends } = await drop('first', {
          kind,
        })
        if (wrong === '空の本文') await textarea.setValue('　\n')
        if (wrong === '281文字') await textarea.setValue('あ'.repeat(281))
        if (wrong === '画像を送っている間')
          await pickFiles(new File(['image'], 'photo.jpg', { type: 'image/jpeg' }))
        await submit()
        expect(openConfirms()).toHaveLength(0)
        expect(sends()).toEqual([])
        expect(button.attributes('disabled')).toBeDefined()
        const count = {
          空の本文: '残り 280',
          '281文字': '残り -1',
          画像を送っている間: `残り ${280 - [...TEXT].length}`,
        }[wrong]
        expect(remaining().text()).toBe(count)
        await textarea.setValue(TEXT)
        upload.resolve({ key: 'tmp/1/photo.webp', url: 'https://example.com/photo.webp' })
        await flushPromises()
        await submit()
        theConfirm()
        expect(sends()).toEqual([])
      })

      it('イベントの項目に誤りがあれば確認を出さず欄の下に出し、直すと確認する', async () => {
        const { wrapper, submit, sends } = await drop('first', { kind: 'event' })
        const title = wrapper.get<HTMLInputElement>('input[name="event.title"]')
        await title.setValue('')
        await submit()
        expect(openConfirms()).toHaveLength(0)
        expect(sends()).toEqual([])
        expect(wrapper.text()).toContain('題名を入力してください')
        expect(document.activeElement).toBe(title.element)
        await title.setValue('1月の読書会')
        await submit()
        theConfirm()
        expect(sends()).toEqual([])
      })

      it.each(KINDS)('%s：ふつうの投稿では、外でもグループでも確認を出さない', async (kind) => {
        vi.mocked(postsApi.createPost).mockResolvedValue(post())
        for (const group of [undefined, openGroup]) {
          const { wrapper, textarea, submit } = await setup({ kind, initialGroup: group })
          await textarea.setValue(TEXT)
          if (kind === 'event') await fillEvent(wrapper.getComponent({ name: 'EventFields' }))
          await submit()
          expect(openConfirms()).toHaveLength(0)
        }
        const inputs = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input.groupId)
        expect(inputs).toEqual([undefined, openGroup.id])
      })

      it.each(KINDS.flatMap((kind) => [false, true].map((back) => ({ kind, back }))))(
        '$kind：グループを選び直したあとは確認を出さない（自分で外に替える=$back）',
        async ({ kind, back }) => {
          const { wrapper, submit, line, sends } = await drop('409', { kind })
          await choosePlace(wrapper, approvalGroup.name)
          expect(line().exists()).toBe(false)
          if (back) await choosePlace(wrapper, '自分のタイムライン')
          await submit()
          expect(openConfirms()).toHaveLength(0)
          expect(sends()).toEqual([
            back ? outside(kind) : { ...outside(kind), groupId: approvalGroup.id },
          ])
        },
      )

      it.each(KINDS)('%s の編集では、確認を出さずに保存する', async (kind) => {
        vi.mocked(fetchPostableGroups).mockResolvedValue([])
        vi.mocked(postsApi.updatePost).mockResolvedValue(post())
        const { submit } = await setup({
          post: postDetail({
            group: openGroup,
            ...(kind === 'event' && {
              type: 'event',
              event: eventDetail({ onlineUrl: 'https://meet.example/reading' }),
            }),
          }),
        })
        await submit()
        expect(openConfirms()).toHaveLength(0)
        expect(postsApi.updatePost).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('イベントの編集（#92）', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
      vi.mocked(postsApi.updatePost).mockResolvedValue(
        post({ type: 'event', event: eventSummary() }),
      )
    })
    afterEach(() => vi.useRealTimers())

    const editing = () =>
      postDetail({
        type: 'event',
        event: eventDetail({ onlineUrl: 'https://meet.example/reading' }),
      })

    it('kind が normal でも詳細から全項目を初期表示し、editing を渡す', async () => {
      const { wrapper, textarea, button, dirty } = await setup({ post: editing(), kind: 'normal' })
      expect(textarea.attributes('aria-label')).toBe('説明')
      expect(button.text()).toBe('保存する')
      expect(wrapper.getComponent({ name: 'EventFields' }).props('editing')).toBe(true)
      for (const [name, value] of Object.entries({
        title: '1月の読書会',
        startsAt: '2027-01-10',
        endsAt: '2027-01-10',
        deadlineAt: '2027-01-09',
        capacity: '6',
        onlineUrl: 'https://meet.example/reading',
      })) {
        expect(wrapper.get<HTMLInputElement>(`input[name="event.${name}"]`).element.value).toBe(
          value,
        )
      }
      expect(
        wrapper.findAllComponents({ name: 'VSelect' }).map((select) => select.props('modelValue')),
      ).toEqual(['14', '00', '16', '00', '23', '55'])
      expect(dirty()).toBe(false)
    })

    it('イベントの項目だけ変えて戻すと dirty も戻る', async () => {
      const { wrapper, dirty } = await setup({ post: editing() })
      const capacity = wrapper.get('input[name="event.capacity"]')
      await capacity.setValue('7')
      expect(dirty()).toBe(true)
      await capacity.setValue('6')
      expect(dirty()).toBe(false)
    })

    it('定員だけ変えたら定員だけ送り、成功の文と言葉を知らせる', async () => {
      const saved = post({ type: 'event', event: eventSummary({ capacity: 7 }) })
      vi.mocked(postsApi.updatePost).mockResolvedValue(saved)
      const collected = collectPostEvents()
      scope = collected.scope
      const { wrapper, submit, pinia } = await setup({ post: editing() })
      await wrapper.get('input[name="event.capacity"]').setValue('7')
      await submit()
      expect(postsApi.updatePost).toHaveBeenCalledExactlyOnceWith(1, {
        content: editing().content,
        event: { capacity: 7 },
      })
      expect(postsApi.createPost).not.toHaveBeenCalled()
      expect(collected.events).toEqual([{ type: 'updated', post: saved }])
      expect(useSnackbarStore(pinia).message).toBe('投稿を更新しました')
      expect(wrapper.emitted('done')).toHaveLength(1)
    })

    it.each([false, true])(
      '何も変えない・正規化だけ=%s なら event のキーを送らない',
      async (normalize) => {
        const { wrapper, submit } = await setup({ post: editing() })
        // 欄の存在を先に確認し、未実装のフォームが event を送らないだけで通るのを防ぐ。
        const capacity = wrapper.get('input[name="event.capacity"]')
        if (normalize) await capacity.setValue('６')
        await submit()
        expect(postsApi.updatePost).toHaveBeenCalledTimes(1)
        expect(vi.mocked(postsApi.updatePost).mock.calls[0]?.[1]).not.toHaveProperty('event')
      },
    )

    it('過ぎた締め切りを変えず会場だけ直して保存できる', async () => {
      const target = postDetail({
        type: 'event',
        event: eventDetail({
          locationType: 'venue',
          venue: '元の会場',
          deadlineAt: '2026-12-26T05:00:00Z',
        }),
      })
      const { wrapper, submit } = await setup({ post: target })
      await wrapper.get('input[name="event.venue"]').setValue('新しい会場')
      await submit()
      expect(postsApi.updatePost).toHaveBeenCalledWith(1, {
        content: target.content,
        event: { venue: '新しい会場' },
      })
    })

    it('会場に切り替えると URL を送らず、種類と会場だけ送る', async () => {
      const { wrapper, submit } = await setup({ post: editing() })
      await wrapper.get('input[name="event.locationType"][value="venue"]').setValue()
      await wrapper.get('input[name="event.venue"]').setValue('渋谷のカフェ')
      await submit()
      expect(postsApi.updatePost).toHaveBeenCalledWith(1, {
        content: editing().content,
        event: { locationType: 'venue', venue: '渋谷のカフェ' },
      })
    })

    it('入力の誤りは送信せず欄の下に出す', async () => {
      const { wrapper, submit } = await setup({ post: editing() })
      await wrapper.get('input[name="event.title"]').setValue('')
      await submit()
      expect(postsApi.updatePost).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('題名を入力してください')
    })

    it('定員の409は欄に結び付き、入力をすべて残す', async () => {
      const message = '定員は今の参加者の数（3人）より少なくできません'
      vi.mocked(postsApi.updatePost).mockRejectedValue(
        new ApiError(409, 'CAPACITY_BELOW_PARTICIPANTS', message, { 'event.capacity': message }),
      )
      const { wrapper, textarea, submit } = await setup({ post: editing() })
      const capacity = wrapper.get<HTMLInputElement>('input[name="event.capacity"]')
      await capacity.setValue('2')
      await submit()
      const ids = capacity.attributes('aria-describedby')?.split(' ') ?? []
      expect(ids.map((id) => document.getElementById(id)?.textContent).join(' ')).toContain(message)
      expect(wrapper.find('.v-alert').exists()).toBe(false)
      expect(capacity.element.value).toBe('2')
      expect((textarea.element as HTMLTextAreaElement).value).toBe(editing().content)
      expect(wrapper.get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe(
        'https://meet.example/reading',
      )
      expect(wrapper.emitted('done')).toBeUndefined()
    })

    it.each([
      ['EVENT_STARTED', '開始したイベントは取り消し・変更できません'],
      ['EVENT_CANCELED', 'このイベントは中止されました'],
      ['USER_CHANGED', '別のアカウントに切り替わっています。ページを読み込み直してください'],
    ])('%s は入力を残して上に出す', async (code, message) => {
      vi.mocked(postsApi.updatePost).mockRejectedValue(new ApiError(409, code, message))
      const { wrapper, textarea, submit } = await setup({ post: editing() })
      await wrapper.get('input[name="event.capacity"]').setValue('7')
      await textarea.setValue('書きかけの説明')
      await submit()
      const alert = wrapper.get('.v-alert')
      expect(alert.text()).toContain(message)
      expect(
        alert.element.compareDocumentPosition(textarea.element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect((textarea.element as HTMLTextAreaElement).value).toBe('書きかけの説明')
      expect(wrapper.get<HTMLInputElement>('input[name="event.capacity"]').element.value).toBe('7')
      expect(wrapper.get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe(
        'https://meet.example/reading',
      )
      expect(wrapper.emitted('done')).toBeUndefined()
    })

    it('一覧の形の event なら kind が event でも欄を出さず event も送らない', async () => {
      const { wrapper, submit } = await setup({
        post: post({ type: 'event', event: eventSummary() }),
        kind: 'event',
      })
      expect(wrapper.find('input[name="event.title"]').exists()).toBe(false)
      await submit()
      expect(postsApi.updatePost).toHaveBeenCalledTimes(1)
      expect(vi.mocked(postsApi.updatePost).mock.calls[0]?.[1]).not.toHaveProperty('event')
    })
  })

  describe('イベントの入力（#83）', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
    })
    afterEach(() => vi.useRealTimers())

    it('説明の欄と本の下・ツールの上にイベント欄を出し、イベントを送る', async () => {
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper, textarea, submit } = await setup({ kind: 'event', initialBook: book })
      expect(textarea.attributes('aria-label')).toBe('説明')
      expect(textarea.attributes('placeholder')).toBe('説明')
      const title = wrapper.get('input[name="event.title"]')
      expect(
        wrapper.get('[data-test="attached-book"]').element.compareDocumentPosition(title.element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        title.element.compareDocumentPosition(wrapper.get('[data-test="attach-book"]').element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      await textarea.setValue('説明')
      await fillEvent(wrapper)
      await submit()
      expect(postsApi.createPost).toHaveBeenCalledWith({
        content: '説明',
        bookId: book.id,
        event: eventInput(),
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
    })

    it('イベント欄が空でも本文があれば押せ、送ると欄の下に誤りを出してAPIを呼ばない', async () => {
      const { wrapper, textarea, button, submit } = await setup({ kind: 'event' })
      await textarea.setValue('説明')
      expect(button.attributes('disabled')).toBeUndefined()
      await submit()
      expect(postsApi.createPost).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('題名を入力してください')
      expect(document.activeElement).toBe(wrapper.get('input[name="event.title"]').element)
    })

    it('サーバーの event.capacity の誤りを欄の下に出して全入力を残す', async () => {
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '入力を確認してください', {
          'event.capacity': '定員は2〜100人で入力してください',
        }),
      )
      const { wrapper, textarea, submit } = await setup({ kind: 'event' })
      await textarea.setValue('説明')
      await fillEvent(wrapper)
      await submit()
      const capacity = wrapper.get<HTMLInputElement>('input[name="event.capacity"]')
      const ids = capacity.attributes('aria-describedby')?.split(' ') ?? []
      expect(ids.map((id) => document.getElementById(id)?.textContent).join(' ')).toContain(
        '定員は2〜100人で入力してください',
      )
      expect(capacity.element.value).toBe('6')
      expect(wrapper.get<HTMLInputElement>('input[name="event.title"]').element.value).toBe(
        '1月の読書会',
      )
      expect(wrapper.get<HTMLInputElement>('input[name="event.onlineUrl"]').element.value).toBe(
        'https://meet.example/reading',
      )
      expect((textarea.element as HTMLTextAreaElement).value).toBe('説明')
      for (const [name, value] of [
        ['startsAt', '2027-01-10'],
        ['endsAt', '2027-01-10'],
        ['deadlineAt', '2027-01-09'],
      ]) {
        expect(wrapper.get<HTMLInputElement>(`input[name="event.${name}"]`).element.value).toBe(
          value,
        )
      }
      const selects = wrapper.findAllComponents({ name: 'VSelect' })
      expect(selects).toHaveLength(6)
      expect(selects.map((select) => select.props('modelValue'))).toEqual([
        '14',
        '00',
        '16',
        '00',
        '23',
        '55',
      ])
      expect(document.activeElement).toBe(capacity.element)
    })

    it('失敗後の同内容は同じ番号、定員だけ直すと別の番号、種類を変えても別の番号', async () => {
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper, textarea, submit } = await setup({ kind: 'event' })
      await textarea.setValue('説明')
      await fillEvent(wrapper)
      await submit()
      await submit()
      await wrapper.get('input[name="event.capacity"]').setValue('7')
      await submit()
      await wrapper.setProps({ kind: 'normal' })
      await submit()
      const inputs = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
      const keys = inputs.map((input) => input.requestKey)
      expect(keys).toHaveLength(4)
      expect(keys[1]).toBe(keys[0])
      expect(keys[2]).not.toBe(keys[1])
      expect(keys[3]).not.toBe(keys[2])
      expect(inputs[3]).not.toHaveProperty('event')
      expect(inputs[2]).toHaveProperty('event.capacity', 7)
    })

    it('種類だけなら dirty は false、題名を入れて普通に戻しても true で、往復すると入力が残る', async () => {
      const { wrapper, dirty } = await setup()
      expect(dirty()).toBe(false)
      await wrapper.setProps({ kind: 'event' })
      expect(dirty()).toBe(false)
      await wrapper.get('input[name="event.title"]').setValue('書きかけ')
      expect(dirty()).toBe(true)
      await wrapper.setProps({ kind: 'normal' })
      expect(dirty()).toBe(true)
      expect(wrapper.find('input[name="event.title"]').exists()).toBe(false)
      await wrapper.setProps({ kind: 'event' })
      expect(wrapper.get<HTMLInputElement>('input[name="event.title"]').element.value).toBe(
        '書きかけ',
      )
    })

    it('ホームの上の欄は種類の切り替えもイベント欄も出さず、event を送らない', async () => {
      vi.mocked(postsApi.createPost).mockResolvedValue(post())
      const { wrapper, textarea, submit } = await setup()
      expect(wrapper.find('[aria-label="投稿の種類"]').exists()).toBe(false)
      expect(wrapper.find('input[name="event.title"]').exists()).toBe(false)
      await textarea.setValue('本文')
      await submit()
      expect(vi.mocked(postsApi.createPost).mock.calls[0]?.[0]).not.toHaveProperty('event')
    })

    it('題名の日本語変換中の Enter は既定の送信を止め、APIを呼ばない', async () => {
      const { wrapper, textarea } = await setup({ kind: 'event' })
      await textarea.setValue('説明')
      await fillEvent(wrapper)
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })
      wrapper.get('input[name="event.title"]').element.dispatchEvent(event)
      await flushPromises()
      // jsdom は Enter の既定動作で送信しないので、preventDefault も確かめる。
      expect(event.defaultPrevented).toBe(true)
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })
  })

  async function setup(props: Record<string, unknown> = {}) {
    const mounted = await mountPart(PostForm, props)
    const textarea = mounted.wrapper.get('textarea[name="content"]')
    const button = mounted.wrapper.get('button[type="submit"]')
    const submit = async () => {
      await mounted.wrapper.get('form').trigger('submit')
      await flushPromises()
    }
    const remaining = () => mounted.wrapper.get('[data-test="remaining"]')
    const attachButton = () => mounted.wrapper.get('[data-test="attach-book"]')
    const attached = () => mounted.wrapper.find('[data-test="attached-book"]')
    // M-07 で本を選んだことにする
    const pick = async (chosen: AttachedBook = book) => {
      mounted.wrapper.findComponent(BookPickerDialog).vm.$emit('pick', chosen)
      await flushPromises()
    }
    const removeBook = async () => {
      await mounted.wrapper.get('[data-test="remove-book"]').trigger('click')
    }
    // jsdom はファイルを選べないので、選ばれた中身を入れてから change を起こす
    const pickFiles = async (...files: File[]) => {
      const input = mounted.wrapper.get<HTMLInputElement>('input[type="file"]')
      Object.defineProperty(input.element, 'files', { value: files, configurable: true })
      await input.trigger('change')
      await flushPromises()
    }
    const thumbnails = () => mounted.wrapper.findAll('[data-test="attached-image"] img')
    const sources = () => thumbnails().map((image) => image.attributes('src'))
    const removeImage = async (index: number) => {
      await mounted.wrapper.findAll('[data-test="remove-image"]')[index]?.trigger('click')
    }
    const imageButton = () => mounted.wrapper.get('[data-test="attach-image"]')
    const mediaError = () => mounted.wrapper.find('[data-test="media-error"]')
    const dirty = () => (mounted.wrapper.vm as unknown as { dirty: boolean }).dirty
    return {
      ...mounted,
      pickFiles,
      thumbnails,
      sources,
      removeImage,
      imageButton,
      mediaError,
      dirty,
      textarea,
      button,
      submit,
      remaining,
      attachButton,
      attached,
      pick,
      removeBook,
    }
  }

  describe('A-02：投稿欄の自分のアイコン', () => {
    const iconUrl = 'https://example.test/me.webp'

    describe.each([
      { mode: '通常', props: {}, label: '本文' },
      { mode: 'イベント', props: { kind: 'event' }, label: '説明' },
      { mode: '編集', props: { post: postDetail() }, label: '本文' },
    ])('$mode', ({ props, label }) => {
      it.each([
        { icon: '画像あり', url: iconUrl, expectedSrc: [iconUrl], expectedPaths: [] },
        { icon: '画像なし', url: null, expectedSrc: [], expectedPaths: [mdiAccountCircle] },
      ])('$icon でも入力欄とアイコンを出す', async ({ url, expectedSrc, expectedPaths }) => {
        const { wrapper, pinia } = await mountPart(PostForm, props)
        useAuthStore(pinia).user = { ...me, iconUrl: url }
        await flushPromises()

        expect(wrapper.find(`textarea[name="content"][aria-label="${label}"]`).exists()).toBe(true)
        const avatar = wrapper.find('[data-test="composer-avatar"]')
        expect(avatar.exists()).toBe(true)
        expect(avatar.findAll('img').map((image) => image.attributes('src'))).toEqual(expectedSrc)
        expect(avatar.findAll('svg path').map((path) => path.attributes('d'))).toEqual(
          expectedPaths,
        )
      })
    })
  })

  it('はじめは残り280で、押せない', async () => {
    const { button, remaining } = await setup()

    expect(remaining().text()).toBe('残り 280')
    expect(button.text()).toBe('投稿する')
    expect(button.attributes('disabled')).toBeDefined()
  })

  it('失敗して同じ内容なら同じ番号、本文・本・画像を直したら新しい番号', async () => {
    vi.mocked(postsApi.createPost).mockRejectedValue(
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    )
    vi.mocked(postsApi.uploadImage).mockResolvedValue({
      key: 'tmp/1/a.webp',
      url: 'https://example.com/a.webp',
    })
    const { textarea, submit, pick, pickFiles } = await setup()
    await textarea.setValue('本文')
    await submit()
    await submit()
    await textarea.setValue('直した本文')
    await submit()
    await pick()
    await submit()
    await pickFiles(new File(['image'], 'a.jpg', { type: 'image/jpeg' }))
    await submit()
    const inputs = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
    const keys = inputs.map((input) => input.requestKey)
    expect(keys).toHaveLength(5)
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{32}$/)
    expect(keys[1]).toBe(keys[0])
    expect(new Set([keys[0], ...keys.slice(2)]).size).toBe(4)
    expect(inputs[3]?.bookId).toBe(7)
    expect(inputs[4]?.media).toEqual(['tmp/1/a.webp'])
  })

  it('送れたあと同じ文をもう一度書いたら新しい番号', async () => {
    vi.mocked(postsApi.createPost).mockResolvedValue(post())
    const { textarea, submit } = await setup()
    await textarea.setValue('本文')
    await submit()
    await textarea.setValue('本文')
    await submit()
    const keys = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input.requestKey)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toMatch(/^[0-9a-f]{32}$/)
    expect(keys[1]).toMatch(/^[0-9a-f]{32}$/)
    expect(keys[1]).not.toBe(keys[0])
  })

  it.each([
    // 前後の空白と改行を取ってから数える（サーバーと同じ）
    ['280文字＋末尾の改行は送れる', 'あ'.repeat(280) + '\n', '残り 0', false],
    ['全角の空白だけは押せない', '　　', '残り 280', true],
    ['281文字は赤で押せない', 'あ'.repeat(281), '残り -1', true],
    ['絵文字は1文字と数える', '📚'.repeat(280), '残り 0', false],
  ])('%s', async (_name, text, count, disabled) => {
    const { textarea, button, remaining } = await setup()

    await textarea.setValue(text)

    expect(remaining().text()).toBe(count)
    expect(button.attributes('disabled') !== undefined).toBe(disabled)
  })

  it('残り20文字から黄色、超えたら赤', async () => {
    const { textarea, remaining } = await setup()

    await textarea.setValue('a'.repeat(259))
    expect(remaining().classes()).not.toContain('warning')
    await textarea.setValue('a'.repeat(260))
    expect(remaining().classes()).toContain('warning')
    await textarea.setValue('a'.repeat(281))
    expect(remaining().classes()).toContain('over')
  })

  it('投稿すると、知らせて「投稿しました」と出し、欄を空にする', async () => {
    const created = post({ id: 9, content: '本文' })
    vi.mocked(postsApi.createPost).mockResolvedValue(created)
    const collected = collectPostEvents()
    scope = collected.scope
    const { wrapper, pinia, textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()

    expect(postsApi.createPost).toHaveBeenCalledWith({
      content: '本文',
      requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
    })
    expect(collected.events).toEqual([{ type: 'created', post: created }])
    expect(useSnackbarStore(pinia).message).toBe('投稿しました')
    expect((textarea.element as HTMLTextAreaElement).value).toBe('')
    expect(wrapper.emitted('done')).toHaveLength(1)
  })

  it('送っているあいだは、2回送らない', async () => {
    vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
    const { textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()
    await submit()

    expect(postsApi.createPost).toHaveBeenCalledTimes(1)
  })

  // 投稿できると欄を空にするので、送っている間に打ち足した文字が消えないようにする
  it('送っているあいだは、本文を書き換えられない', async () => {
    vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
    const { textarea, submit } = await setup()
    await textarea.setValue('本文')
    expect(textarea.attributes('readonly')).toBeUndefined()

    await submit()

    expect(textarea.attributes('readonly')).toBeDefined()
  })

  it('空のときは、フォームを送っても何もしない', async () => {
    const { submit } = await setup()

    await submit()

    expect(postsApi.createPost).not.toHaveBeenCalled()
  })

  it.each([
    ['サーバーの失敗', new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE), POST_FAILED],
    [
      '通信の失敗',
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      NETWORK_ERROR_MESSAGE,
    ],
  ])('%sでは、文言を出して本文を消さない', async (_name, error, text) => {
    vi.mocked(postsApi.createPost).mockRejectedValue(error)
    const { wrapper, textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()

    expect(wrapper.text()).toContain(text)
    expect((textarea.element as HTMLTextAreaElement).value).toBe('本文')
    expect(wrapper.emitted('done')).toBeUndefined()
  })

  it('サーバーの入力の誤りは、欄の下に出す', async () => {
    vi.mocked(postsApi.createPost).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', {
        content: '280文字以内で入力してください',
      }),
    )
    const { wrapper, textarea, submit } = await setup()

    await textarea.setValue('本文')
    await submit()

    expect(wrapper.text()).toContain('280文字以内で入力してください')
  })

  describe('編集', () => {
    it('今の本文が入り、直していなくても「保存する」を押せる', async () => {
      const { textarea, button } = await setup({ post: post({ content: 'もとの本文' }) })

      expect((textarea.element as HTMLTextAreaElement).value).toBe('もとの本文')
      expect(button.text()).toBe('保存する')
      expect(button.attributes('disabled')).toBeUndefined()
    })

    it('保存すると、知らせて「投稿を更新しました」と出す', async () => {
      const saved = post({ content: '直した本文', editedAt: '2026-12-27T03:00:00.000000Z' })
      vi.mocked(postsApi.updatePost).mockResolvedValue(saved)
      const collected = collectPostEvents()
      scope = collected.scope
      const { wrapper, pinia, textarea, submit } = await setup({ post: post() })

      await textarea.setValue('直した本文')
      await submit()

      expect(postsApi.updatePost).toHaveBeenCalledWith(1, { content: '直した本文' })
      expect(collected.events).toEqual([{ type: 'updated', post: saved }])
      expect(useSnackbarStore(pinia).message).toBe('投稿を更新しました')
      expect(wrapper.emitted('done')).toHaveLength(1)
    })

    it('サーバーの失敗は「保存に失敗しました」', async () => {
      vi.mocked(postsApi.updatePost).mockRejectedValue(
        new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const { wrapper, submit } = await setup({ post: post() })

      await submit()

      expect(wrapper.text()).toContain(SAVE_FAILED_MESSAGE)
    })
  })

  describe('本を付ける（P-05）', () => {
    const other: AttachedBook = { id: 9, title: '夜のピクニック', authors: '恩田 陸' }

    it('「本を付ける」で本を選ぶモーダルを開き、選んだ本を出す。外せる', async () => {
      const { wrapper, attachButton, attached, pick, removeBook } = await setup()
      const picker = () => wrapper.findComponent(BookPickerDialog)
      expect(picker().props('modelValue')).toBe(false)
      expect(attachButton().text()).toBe('本を付ける')
      expect(attached().exists()).toBe(false)

      await attachButton().trigger('click')
      expect(picker().props('modelValue')).toBe(true)

      await pick()
      expect(attached().text()).toContain(book.title)
      expect(attached().text()).toContain('J・P・ホーガン')

      await removeBook()
      expect(attached().exists()).toBe(false)
    })

    it('付けた本の ID を送り、投稿できたら本も外す', async () => {
      vi.mocked(postsApi.createPost).mockResolvedValue(post())
      const { textarea, submit, attached, pick } = await setup()

      await textarea.setValue('本文')
      await pick()
      await submit()

      expect(postsApi.createPost).toHaveBeenCalledWith({
        content: '本文',
        bookId: 7,
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(attached().exists()).toBe(false)
    })

    it('本だけでは投稿できない', async () => {
      const { button, pick } = await setup()

      await pick()

      expect(button.attributes('disabled')).toBeDefined()
    })

    it('送っているあいだは、本を替えられない', async () => {
      vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
      const { wrapper, textarea, submit, attachButton, pick } = await setup()
      await textarea.setValue('本文')
      await pick()

      await submit()

      expect(attachButton().attributes('disabled')).toBeDefined()
      expect(wrapper.get('[data-test="remove-book"]').attributes('disabled')).toBeDefined()
    })

    it.each<[string, (AttachedBook | 'remove')[], number | null | undefined]>([
      ['触らなければ送らない', [], undefined],
      ['外したら null を送る', ['remove'], null],
      ['替えたら新しい ID を送る', [other], 9],
      ['同じ本を付け直したら送らない', ['remove', book], undefined],
    ])('編集：%s', async (_name, steps, bookId) => {
      vi.mocked(postsApi.updatePost).mockResolvedValue(post())
      const { submit, attached, pick, removeBook } = await setup({ post: post({ book }) })
      expect(attached().text()).toContain(book.title)

      for (const step of steps) {
        if (step === 'remove') await removeBook()
        else await pick(step)
      }
      await submit()

      const [, sent] = vi.mocked(postsApi.updatePost).mock.calls[0] ?? []
      expect(sent?.bookId).toBe(bookId)
    })
  })

  describe('画像を付ける（P-01）', () => {
    const uploaded = (name: string) => ({
      key: `tmp/1/${name}.webp`,
      url: `https://s3.example/tmp/${name}.webp`,
    })
    const saved = (name: string) => ({
      type: 'image' as const,
      key: `posts/2026/12/${name}.webp`,
      url: `https://s3.example/posts/${name}.webp`,
    })
    const photo = (name = 'a', type = 'image/jpeg', size = 10) =>
      new File([new Uint8Array(size)], name, { type })
    const failed = (status: number | null, fieldErrors: Record<string, string> = {}) =>
      new ApiError(status, 'ERROR', NETWORK_ERROR_MESSAGE, fieldErrors)
    // ファイルの名前を、そのままキーにして返す
    const uploadByName = () =>
      vi
        .mocked(postsApi.uploadImage)
        .mockImplementation((file) => Promise.resolve(uploaded(file.name)))

    it('「画像」でファイルを選ぶ欄を開く。まとめて選べて、画像の形式だけ', async () => {
      const { wrapper, imageButton } = await setup()
      const input = wrapper.get<HTMLInputElement>('input[type="file"]')
      const clicked = vi.spyOn(input.element, 'click')

      await imageButton().trigger('click')

      expect(clicked).toHaveBeenCalled()
      expect(input.attributes('multiple')).toBeDefined()
      expect(input.attributes('accept')).toBe('image/jpeg,image/png,image/webp,image/gif')
      expect(imageButton().attributes('aria-label')).toBe('画像')
    })

    it('1枚ずつ順に送り、付いた順に見本を出す', async () => {
      let arrive: () => void = () => {}
      vi.mocked(postsApi.uploadImage)
        .mockImplementationOnce(
          () => new Promise((resolve) => (arrive = () => resolve(uploaded('a')))),
        )
        .mockResolvedValueOnce(uploaded('b'))
      const { sources, thumbnails, pickFiles } = await setup()

      await pickFiles(photo('a'), photo('b'))
      expect(postsApi.uploadImage).toHaveBeenCalledTimes(1)
      arrive()
      await flushPromises()

      expect(postsApi.uploadImage).toHaveBeenCalledTimes(2)
      expect(sources()).toEqual([uploaded('a').url, uploaded('b').url])
      expect(thumbnails()[0]?.attributes('alt')).toBe('画像1')
    })

    it('付けた画像のキーを送り、投稿できたら見本も消す', async () => {
      uploadByName()
      vi.mocked(postsApi.createPost).mockResolvedValue(post())
      const { textarea, submit, pickFiles, thumbnails } = await setup()

      await textarea.setValue('本文')
      await pickFiles(photo('a'), photo('b'))
      await submit()

      expect(postsApi.createPost).toHaveBeenCalledWith({
        content: '本文',
        media: [uploaded('a').key, uploaded('b').key],
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(thumbnails()).toHaveLength(0)
    })

    it('画像だけでは投稿できない', async () => {
      uploadByName()
      const { button, pickFiles } = await setup()

      await pickFiles(photo())

      expect(button.attributes('disabled')).toBeDefined()
    })

    it('外せる', async () => {
      uploadByName()
      const { sources, pickFiles, removeImage, wrapper } = await setup()
      await pickFiles(photo('a'), photo('b'))
      expect(wrapper.get('[data-test="remove-image"]').attributes('aria-label')).toBe('画像1を外す')

      await removeImage(0)

      expect(sources()).toEqual([uploaded('b').url])
    })

    it.each([
      ['5枚まとめて', 0, 5],
      ['3枚付いていて2枚', 3, 2],
    ])('%sは、選んだ分を全部断る', async (_name, attached, picked) => {
      uploadByName()
      const { pickFiles, thumbnails, mediaError } = await setup()
      if (attached) await pickFiles(...Array.from({ length: attached }, (_, i) => photo(`a${i}`)))
      vi.mocked(postsApi.uploadImage).mockClear()

      await pickFiles(...Array.from({ length: picked }, (_, i) => photo(`b${i}`)))

      expect(postsApi.uploadImage).not.toHaveBeenCalled()
      expect(thumbnails()).toHaveLength(attached)
      expect(mediaError().text()).toBe('画像は4枚までです')
    })

    it.each([
      [
        '種類が違う',
        photo('note.txt', 'text/plain'),
        'JPEG・PNG・WebP・GIF の画像を選んでください',
      ],
      ['5MB を超える', photo('big', 'image/png', 5 * 1024 * 1024 + 1), '画像は1枚5MBまでです'],
    ])('%sファイルは送らずに文言を出し、ほかは付ける', async (_name, bad, message) => {
      uploadByName()
      const { pickFiles, sources, mediaError } = await setup()

      await pickFiles(bad, photo('good'))

      expect(postsApi.uploadImage).toHaveBeenCalledTimes(1)
      expect(sources()).toEqual([uploaded('good').url])
      expect(mediaError().text()).toBe(message)
    })

    it.each([
      [
        'サーバーの断り',
        failed(422, { file: '画像の縦横が大きすぎます' }),
        '画像の縦横が大きすぎます',
      ],
      ['サーバーの失敗', failed(500), '画像の送信に失敗しました'],
      ['通信の失敗', failed(null), '画像の送信に失敗しました'],
    ])('%sの画像は外して文言を出し、次の画像は送る', async (_name, error, message) => {
      vi.mocked(postsApi.uploadImage)
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(uploaded('b'))
      const { pickFiles, sources, mediaError } = await setup()

      await pickFiles(photo('a'), photo('b'))

      expect(sources()).toEqual([uploaded('b').url])
      expect(mediaError().text()).toBe(message)
    })

    it('次に選んだら、前の文言は消す', async () => {
      uploadByName()
      const { pickFiles, mediaError } = await setup()
      await pickFiles(photo('note.txt', 'text/plain'))

      await pickFiles(photo())

      expect(mediaError().exists()).toBe(false)
    })

    it('送っているあいだは「投稿する」も「画像」も押せず、閉じる前の確認に数える', async () => {
      vi.mocked(postsApi.uploadImage).mockReturnValue(new Promise(() => {}))
      const { textarea, button, imageButton, pickFiles, submit, dirty } = await setup()
      await textarea.setValue('本文')

      await pickFiles(photo())
      await submit()

      expect(button.attributes('disabled')).toBeDefined()
      expect(imageButton().attributes('disabled')).toBeDefined()
      expect(postsApi.createPost).not.toHaveBeenCalled()
      expect(dirty()).toBe(true)
    })

    it('閉じたあと（部品がなくなったあと）は、残りの画像を送らない', async () => {
      let arrive: () => void = () => {}
      vi.mocked(postsApi.uploadImage).mockImplementation(
        () => new Promise((resolve) => (arrive = () => resolve(uploaded('a')))),
      )
      const { wrapper, pickFiles } = await setup()
      await pickFiles(photo('a'), photo('b'))

      wrapper.unmount()
      arrive()
      await flushPromises()

      expect(postsApi.uploadImage).toHaveBeenCalledTimes(1)
    })

    it('付けると閉じる前に確かめ、全部外せば確かめない', async () => {
      uploadByName()
      const { pickFiles, removeImage, dirty } = await setup()
      expect(dirty()).toBe(false)

      await pickFiles(photo())
      expect(dirty()).toBe(true)

      await removeImage(0)
      expect(dirty()).toBe(false)
    })

    it('投稿を送っているあいだは、画像を足すのも外すのもできない', async () => {
      uploadByName()
      vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
      const { wrapper, textarea, submit, pickFiles, imageButton } = await setup()
      await textarea.setValue('本文')
      await pickFiles(photo())

      await submit()

      expect(imageButton().attributes('disabled')).toBeDefined()
      expect(wrapper.get('[data-test="remove-image"]').attributes('disabled')).toBeDefined()
    })

    it('サーバーが画像を断ったら、理由を画像の下に出し、外すと消す', async () => {
      uploadByName()
      const message = '画像・動画が見つかりません。選び直してください'
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', { media: message }),
      )
      const { textarea, submit, pickFiles, mediaError, removeImage, sources } = await setup()
      await textarea.setValue('本文')
      await pickFiles(photo())

      await submit()
      expect(mediaError().text()).toBe(message)
      expect(sources()).toHaveLength(1)

      await removeImage(0)
      expect(mediaError().exists()).toBe(false)
    })

    it('投稿を押したら、前の文言は消して、サーバーが断った理由を出す', async () => {
      uploadByName()
      const message = '画像・動画が見つかりません。選び直してください'
      vi.mocked(postsApi.createPost).mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '入力内容を確認してください', { media: message }),
      )
      const { textarea, submit, pickFiles, mediaError } = await setup()
      await textarea.setValue('本文')
      await pickFiles(photo('note.txt', 'text/plain'), photo('good'))

      await submit()

      expect(mediaError().text()).toBe(message)
    })

    it('見本が読めないときは、文言にする。外すことはできる', async () => {
      const { wrapper, thumbnails, removeImage } = await setup({
        post: post({ media: [saved('a'), saved('b')] }),
      })

      await thumbnails()[0]?.trigger('error')

      const items = () => wrapper.findAll('[data-test="attached-image"]')
      expect(items()[0]?.text()).toBe('画像を表示できません')
      expect(thumbnails()).toHaveLength(1)
      await removeImage(0)
      expect(items()).toHaveLength(1)
    })

    it.each<[string, number[], string[] | undefined]>([
      ['触らなければ送らない', [], undefined],
      ['1枚外したら、残りを送る', [0], [saved('b').key]],
      ['全部外したら、空の並びを送る', [0, 0], []],
    ])('編集：%s', async (_name, removals, media) => {
      vi.mocked(postsApi.updatePost).mockResolvedValue(post())
      const target = post({ media: [saved('a'), saved('b')] })
      const { submit, sources, removeImage, dirty } = await setup({ post: target })
      expect(sources()).toEqual([saved('a').url, saved('b').url])

      for (const index of removals) await removeImage(index)
      expect(dirty()).toBe(removals.length > 0)
      await submit()

      const [, sentValue] = vi.mocked(postsApi.updatePost).mock.calls[0] ?? []
      expect(sentValue?.media).toEqual(media)
    })

    it('編集：足した画像は、残した画像のあとに送る', async () => {
      uploadByName()
      vi.mocked(postsApi.updatePost).mockResolvedValue(post())
      const { submit, pickFiles } = await setup({ post: post({ media: [saved('a')] }) })

      await pickFiles(photo('b'))
      await submit()

      const [, sentValue] = vi.mocked(postsApi.updatePost).mock.calls[0] ?? []
      expect(sentValue?.media).toEqual([saved('a').key, uploaded('b').key])
    })
  })

  describe('動画を付ける（P-07）', () => {
    const createObjectURL = vi.fn<(file: Blob) => string>()
    const revokeObjectURL = vi.fn<(url: string) => void>()
    const REFUSED = 'MP4 の動画を選んでください'
    const LIMIT = '動画は100MB・2分20秒までです'
    const MIXED = '画像と動画は一緒に投稿できません'
    const WAITING = '動画を確かめています。数秒かかることがあります'
    const savedVideo = {
      type: 'video' as const,
      key: 'posts/2026/12/old.mp4',
      url: 'https://s3.example/posts/old.mp4',
    }
    const savedImage = {
      type: 'image' as const,
      key: 'posts/2026/12/a.webp',
      url: 'https://s3.example/posts/a.webp',
    }
    const newImage = { key: 'tmp/1/b.webp', url: 'https://s3.example/tmp/b.webp' }
    const newVideo = (n: number) => `tmp/1/video-${n}.mp4`
    const clip = (name = 'a') => new File(['movie'], `${name}.mp4`, { type: 'video/mp4' })
    const photo = () => new File(['image'], 'b.jpg', { type: 'image/jpeg' })
    const rejection = (status: number | null, fieldErrors: Record<string, string> = {}) =>
      new ApiError(status, 'ERROR', NETWORK_ERROR_MESSAGE, fieldErrors)

    beforeAll(() => {
      // jsdom にはない。部品を片付ける afterEach のあとで戻すので、afterAll にする
      Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
      Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })
    })
    afterAll(() => {
      Reflect.deleteProperty(URL, 'createObjectURL')
      Reflect.deleteProperty(URL, 'revokeObjectURL')
    })

    beforeEach(() => {
      let urls = 0
      let uploads = 0
      createObjectURL.mockImplementation(() => `blob:${++urls}`)
      videoFile.videoFileError.mockReturnValue(null)
      videoFile.videoLengthError.mockResolvedValue(null)
      videoApi.requestVideoUpload.mockImplementation(() => {
        uploads += 1
        return Promise.resolve({ key: newVideo(uploads), uploadUrl: 'https://s3.example/put' })
      })
      videoApi.putVideo.mockResolvedValue()
      vi.mocked(postsApi.uploadImage).mockResolvedValue(newImage)
      vi.mocked(postsApi.createPost).mockResolvedValue(post())
      vi.mocked(postsApi.updatePost).mockResolvedValue(post())
    })

    // 投稿できない状態を作る
    const stall = {
      checking: () => videoFile.videoLengthError.mockReturnValue(new Promise(() => {})),
      uploading: () => videoApi.putVideo.mockReturnValue(new Promise(() => {})),
      failed: () => videoApi.putVideo.mockRejectedValue(new Error('cut')),
    }

    // jsdom はファイルを選べないので、選ばれた中身を入れてから change を起こす
    async function choose(
      input: { element: Element; trigger: (event: string) => Promise<void> },
      file: File,
    ) {
      Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
      await input.trigger('change')
      await flushPromises()
    }

    async function videoSetup(props: Record<string, unknown> = {}) {
      const mounted = await setup(props)
      const { wrapper } = mounted
      const videoButton = () => wrapper.get<HTMLButtonElement>('[data-test="attach-video"]')
      const videoInput = () => wrapper.get<HTMLInputElement>('input[aria-label="動画を選ぶ"]')
      const imageInput = () => wrapper.get<HTMLInputElement>('input[aria-label="画像を選ぶ"]')
      const pickVideo = (file = clip()) => choose(videoInput(), file)
      const pickImage = () => choose(imageInput(), photo())
      const preview = () => wrapper.find('video[aria-label="選んだ動画"]')
      const removeButton = () => wrapper.get<HTMLButtonElement>('[data-test="remove-video"]')
      const retryButton = () => wrapper.get<HTMLButtonElement>('[data-test="retry-video"]')
      const removeVideo = async () => {
        await removeButton().trigger('click')
        await flushPromises()
      }
      const retry = async () => {
        await retryButton().trigger('click')
        await flushPromises()
      }
      const videoStatus = () => wrapper.get('[data-test="video-status"]').text()
      const errorText = () => wrapper.find('[data-test="media-error"]')
      const sendDisabled = () => mounted.button.attributes('disabled') !== undefined
      const videoDisabled = () => videoButton().attributes('disabled') !== undefined
      const imageDisabled = () => mounted.imageButton().attributes('disabled') !== undefined
      return {
        ...mounted,
        videoButton,
        videoInput,
        imageInput,
        pickVideo,
        pickImage,
        preview,
        removeButton,
        retryButton,
        removeVideo,
        retry,
        videoStatus,
        errorText,
        sendDisabled,
        videoDisabled,
        imageDisabled,
      }
    }

    const created = () => vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
    const updated = () => vi.mocked(postsApi.updatePost).mock.calls.map(([, input]) => input)

    it('「動画」で欄を開く。MP4 を1本だけ。画像の欄より後ろに置く', async () => {
      const { wrapper, videoButton, videoInput } = await videoSetup()
      const clicked = vi.spyOn(videoInput().element, 'click')

      await videoButton().trigger('click')

      expect(clicked).toHaveBeenCalled()
      expect(videoButton().text()).toBe('動画')
      expect(videoButton().attributes('aria-label')).toBe('動画')
      expect(videoInput().attributes('accept')).toBe('video/mp4')
      expect(videoInput().attributes('multiple')).toBeUndefined()
      expect(
        wrapper.findAll('input[type="file"]').map((input) => input.attributes('aria-label')),
      ).toEqual(['画像を選ぶ', '動画を選ぶ'])
      expect(
        wrapper.findAll('[data-test^="attach-"]').map((item) => item.attributes('data-test')),
      ).toEqual(['attach-image', 'attach-video', 'attach-book'])
    })

    it('同じファイルを選び直せるように、欄の値を空に戻す', async () => {
      const { videoInput, pickVideo } = await videoSetup()
      const set = vi.fn<(value: string) => void>()
      Object.defineProperty(videoInput().element, 'value', {
        configurable: true,
        get: () => 'C:\\fakepath\\a.mp4',
        set,
      })

      await pickVideo()

      expect(set).toHaveBeenCalledWith('')
    })

    it('選ぶと送り、投稿するとキーと requestKey が渡って、見本が消える', async () => {
      const file = clip()
      const {
        textarea,
        submit,
        pickVideo,
        preview,
        videoStatus,
        videoDisabled,
        imageDisabled,
        dirty,
      } = await videoSetup()
      expect(dirty()).toBe(false)

      await textarea.setValue('本文')
      await pickVideo(file)

      expect(videoApi.requestVideoUpload).toHaveBeenCalledExactlyOnceWith(file.size)
      expect(videoApi.putVideo).toHaveBeenCalledExactlyOnceWith(
        'https://s3.example/put',
        file,
        expect.any(Function),
        expect.any(AbortSignal),
      )
      expect(preview().attributes('src')).toBe('blob:1')
      expect(videoStatus()).toBe('動画の準備ができました')
      await submit()

      expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith({
        content: '本文',
        media: [newVideo(1)],
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(preview().exists()).toBe(false)
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')
      expect(videoDisabled()).toBe(false)
      expect(imageDisabled()).toBe(false)
      expect(dirty()).toBe(false)
    })

    it('動画だけでは投稿できない', async () => {
      const { pickVideo, preview, sendDisabled, submit } = await videoSetup()

      await pickVideo()
      await submit()

      expect(preview().exists()).toBe(true)
      expect(sendDisabled()).toBe(true)
      expect(postsApi.createPost).not.toHaveBeenCalled()
    })

    it.each([
      ['checking', false],
      ['uploading', false],
      ['failed', false],
      ['checking', true],
      ['uploading', true],
      ['failed', true],
    ] as const)('%s の間は投稿されず、閉じる前に確かめる（編集=%s）', async (state, edit) => {
      stall[state]()
      const { textarea, pickVideo, preview, sendDisabled, submit, dirty } = await videoSetup(
        edit ? { post: post() } : {},
      )

      await pickVideo()
      // 本文を打つ前に見る（打つと、それだけで true になる）
      expect(dirty()).toBe(true)
      await textarea.setValue('本文')
      await submit()

      expect(preview().exists()).toBe(true)
      expect(sendDisabled()).toBe(true)
      expect(postsApi.createPost).not.toHaveBeenCalled()
      expect(postsApi.updatePost).not.toHaveBeenCalled()
    })

    it('動画を付けただけでも、閉じる前に確かめる。外せば確かめない', async () => {
      const { pickVideo, removeVideo, dirty } = await videoSetup()
      expect(dirty()).toBe(false)

      stall.uploading()
      await pickVideo()
      expect(dirty()).toBe(true)

      await removeVideo()
      expect(dirty()).toBe(false)
    })

    it('送信中に閉じると、送信を止める', async () => {
      stall.uploading()
      const { wrapper, pickVideo } = await videoSetup()
      await pickVideo()
      const signal = videoApi.putVideo.mock.calls[0]?.[3]
      expect(signal?.aborted).toBe(false)

      wrapper.unmount()

      expect(signal?.aborted).toBe(true)
    })

    it('送れなかったら「もう一度送る」で、新しいキーで投稿できる', async () => {
      videoApi.putVideo.mockRejectedValueOnce(new Error('cut'))
      const { wrapper, textarea, pickVideo, retry, sendDisabled, submit } = await videoSetup()
      await textarea.setValue('本文')
      await pickVideo()
      expect(wrapper.text()).toContain('動画の送信に失敗しました')
      expect(sendDisabled()).toBe(true)

      await retry()
      await submit()

      expect(videoApi.requestVideoUpload).toHaveBeenCalledTimes(2)
      expect(created()[0]?.media).toEqual([newVideo(2)])
    })

    describe('画像と混ぜない', () => {
      it('画像があれば「動画」は押せない。外せば押せる', async () => {
        const { pickImage, removeImage, videoDisabled } = await videoSetup()
        expect(videoDisabled()).toBe(false)

        await pickImage()
        expect(videoDisabled()).toBe(true)

        await removeImage(0)
        expect(videoDisabled()).toBe(false)
      })

      it('画像を送っている間も「動画」は押せない', async () => {
        vi.mocked(postsApi.uploadImage).mockReturnValue(new Promise(() => {}))
        const { pickImage, videoDisabled } = await videoSetup()

        await pickImage()

        expect(videoDisabled()).toBe(true)
      })

      it.each(['checking', 'uploading', 'failed', 'ready'] as const)(
        '%s の動画があれば「画像」は押せない。「動画」は押せる。外せば戻る',
        async (state) => {
          if (state !== 'ready') stall[state]()
          const { pickVideo, removeVideo, imageDisabled, videoDisabled } = await videoSetup()
          expect(imageDisabled()).toBe(false)

          await pickVideo()
          expect(imageDisabled()).toBe(true)
          expect(videoDisabled()).toBe(false)

          await removeVideo()
          expect(imageDisabled()).toBe(false)
        },
      )

      it('投稿を送っている間は「動画」も「動画を外す」も押せない', async () => {
        vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
        const { textarea, pickVideo, removeButton, videoDisabled, submit } = await videoSetup()
        await textarea.setValue('本文')
        await pickVideo()

        await submit()

        expect(videoDisabled()).toBe(true)
        expect(removeButton().attributes('disabled')).toBeDefined()
      })

      it('画像があるのに動画が渡されたら、付けずに文を出す', async () => {
        const { pickImage, pickVideo, preview, thumbnails, errorText } = await videoSetup()
        await pickImage()

        await pickVideo()

        expect(errorText().text()).toBe(MIXED)
        expect(preview().exists()).toBe(false)
        expect(thumbnails()).toHaveLength(1)
        expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()
      })

      it('動画があるのに画像が渡されたら、付けずに文を出す', async () => {
        const { pickImage, pickVideo, preview, thumbnails, errorText } = await videoSetup()
        await pickVideo()

        await pickImage()

        expect(errorText().text()).toBe(MIXED)
        expect(preview().exists()).toBe(true)
        expect(thumbnails()).toHaveLength(0)
        expect(postsApi.uploadImage).not.toHaveBeenCalled()
      })
    })

    it.each(['checking', 'uploading', 'failed', 'ready'] as const)(
      '%s の動画があるときに「動画」を押すと、欄を開かずに文を出す',
      async (state) => {
        if (state !== 'ready') stall[state]()
        const { pickVideo, videoButton, videoInput, errorText, preview } = await videoSetup()
        await pickVideo()
        const clicked = vi.spyOn(videoInput().element, 'click')

        await videoButton().trigger('click')

        expect(clicked).not.toHaveBeenCalled()
        expect(errorText().text()).toBe('動画は1本までです')
        expect(preview().exists()).toBe(true)
      },
    )

    describe('画面で分かる誤り', () => {
      it.each([
        ['種類が違う', () => videoFile.videoFileError.mockReturnValueOnce(REFUSED), REFUSED],
        ['長すぎる', () => videoFile.videoLengthError.mockResolvedValueOnce(LIMIT), LIMIT],
        [
          'サーバーが大きさを断る',
          () => videoApi.requestVideoUpload.mockRejectedValueOnce(rejection(422, { size: LIMIT })),
          LIMIT,
        ],
      ])('%s動画は付けずに文を出し、次に選んだら消す', async (_name, arrange, message) => {
        arrange()
        const { pickVideo, preview, errorText, imageDisabled } = await videoSetup()

        await pickVideo()

        expect(errorText().text()).toBe(message)
        expect(preview().exists()).toBe(false)
        expect(imageDisabled()).toBe(false)

        await pickVideo()

        expect(errorText().exists()).toBe(false)
        expect(preview().exists()).toBe(true)
      })

      it('動画の誤りは、前の画像の誤りに隠れない', async () => {
        const { pickFiles, pickVideo, errorText } = await videoSetup()
        await pickFiles(new File(['text'], 'note.txt', { type: 'text/plain' }))
        videoFile.videoFileError.mockReturnValueOnce(REFUSED)

        await pickVideo()

        expect(errorText().text()).toBe(REFUSED)
      })
    })

    describe('サーバーに断られた動画', () => {
      // 作成と編集で、呼ぶ API だけが違う
      async function refused(edit: boolean) {
        const error = rejection(422, { media: REFUSED })
        if (edit) vi.mocked(postsApi.updatePost).mockRejectedValueOnce(error)
        else vi.mocked(postsApi.createPost).mockRejectedValueOnce(error)
        const mounted = await videoSetup(edit ? { post: post() } : {})
        await mounted.textarea.setValue('本文')
        await mounted.pickVideo()
        await mounted.submit()
        const sends = () => (edit ? updated() : created())
        expect(sends()).toHaveLength(1)
        return { ...mounted, sends }
      }

      it.each([false, true])(
        '見本と理由が残り、もう一度押しても送らない。外すと消えて押せる（編集=%s）',
        async (edit) => {
          const mounted = await refused(edit)
          const { textarea, preview, errorText, sendDisabled, imageDisabled } = mounted
          const { submit, sends, removeVideo, dirty } = mounted

          expect(preview().exists()).toBe(true)
          expect(errorText().text()).toBe(REFUSED)
          expect(sendDisabled()).toBe(true)
          expect(imageDisabled()).toBe(true)
          // 本文をはじめの形に戻しても、動画があるので閉じる前に確かめる
          await textarea.setValue(edit ? post().content : '')
          expect(dirty()).toBe(true)
          await textarea.setValue('直した本文')
          await submit()
          expect(sends()).toHaveLength(1)

          await removeVideo()
          expect(errorText().exists()).toBe(false)
          expect(sendDisabled()).toBe(false)
          expect(imageDisabled()).toBe(false)
          await submit()
          expect(sends()).toHaveLength(2)
          expect(sends()[1]?.media).toBeUndefined()
        },
      )

      it.each([false, true])(
        '「動画」で欄が開き、別の動画を選ぶと入れ替わる（編集=%s）',
        async (edit) => {
          const {
            videoButton,
            videoInput,
            pickVideo,
            preview,
            errorText,
            sendDisabled,
            submit,
            sends,
          } = await refused(edit)
          const clicked = vi.spyOn(videoInput().element, 'click')

          await videoButton().trigger('click')
          expect(clicked).toHaveBeenCalled()
          await pickVideo(clip('other'))

          expect(preview().attributes('src')).toBe('blob:2')
          expect(errorText().exists()).toBe(false)
          expect(sendDisabled()).toBe(false)
          await submit()
          expect(sends()[1]?.media).toEqual([newVideo(2)])
        },
      )
    })

    it.each<[string, () => ApiError]>([
      ['500', () => rejection(500)],
      ['通信の失敗', () => rejection(null)],
      ['409', () => rejection(409)],
      ['本文の 422', () => rejection(422, { content: '280文字以内で入力してください' })],
    ])('%sでは、見本が残り、同じキーで押し直せる', async (_name, error) => {
      vi.mocked(postsApi.createPost).mockRejectedValue(error())
      const { textarea, pickVideo, preview, sendDisabled, submit } = await videoSetup()
      await textarea.setValue('本文')
      await pickVideo()

      await submit()
      expect(preview().exists()).toBe(true)
      expect(sendDisabled()).toBe(false)
      await submit()

      expect(created().map((input) => input.media)).toEqual([[newVideo(1)], [newVideo(1)]])
      expect(videoApi.requestVideoUpload).toHaveBeenCalledTimes(1)
      // 送る中身が同じなので、同じ番号（2件にならない）
      expect(created()[1]?.requestKey).toBe(created()[0]?.requestKey)
    })

    it('動画を選び直すと、新しい requestKey になる', async () => {
      vi.mocked(postsApi.createPost).mockRejectedValue(rejection(null))
      const { textarea, pickVideo, removeVideo, submit } = await videoSetup()
      await textarea.setValue('本文')
      await pickVideo()
      await submit()

      await removeVideo()
      await pickVideo(clip('other'))
      await submit()

      expect(created()[1]?.media).toEqual([newVideo(2)])
      expect(created()[1]?.requestKey).not.toBe(created()[0]?.requestKey)
    })

    describe('「投稿する」のあとの待ちの文', () => {
      it.each([false, true])('新しい動画なら出す（編集=%s）', async (edit) => {
        vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
        vi.mocked(postsApi.updatePost).mockReturnValue(new Promise(() => {}))
        const { textarea, pickVideo, videoStatus, submit } = await videoSetup(
          edit ? { post: post() } : {},
        )
        await textarea.setValue('本文')
        await pickVideo()
        expect(videoStatus()).toBe('動画の準備ができました')

        await submit()

        expect(videoStatus()).toBe(WAITING)
      })

      it('動画に触らない編集では出ない', async () => {
        vi.mocked(postsApi.updatePost).mockReturnValue(new Promise(() => {}))
        const { videoStatus, submit } = await videoSetup({ post: post({ media: [savedVideo] }) })

        await submit()

        expect(postsApi.updatePost).toHaveBeenCalledTimes(1)
        expect(videoStatus()).toBe('')
      })

      it('画像だけの投稿では出ない', async () => {
        vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
        const { wrapper, textarea, pickFiles, submit } = await setup()
        await textarea.setValue('本文')
        await pickFiles(photo())

        await submit()

        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        expect(wrapper.text()).not.toContain(WAITING)
      })
    })

    describe('編集', () => {
      it('動画の投稿を開くと、動画の見本だけが出て、画像の見本は1つもない', async () => {
        const { wrapper, preview, videoStatus, sendDisabled, imageDisabled, dirty } =
          await videoSetup({ post: post({ media: [savedVideo] }) })

        expect(wrapper.findAll('[data-test="attached-image"]')).toHaveLength(0)
        expect(preview().attributes('src')).toBe(savedVideo.url)
        expect(videoStatus()).toBe('')
        expect(sendDisabled()).toBe(false)
        expect(imageDisabled()).toBe(true)
        expect(dirty()).toBe(false)
        expect(videoApi.requestVideoUpload).not.toHaveBeenCalled()
      })

      type Step = 'removeVideo' | 'removeImage' | 'pickVideo' | 'pickImage'

      it.each<[string, typeof savedVideo | typeof savedImage, Step[], string[] | undefined]>([
        ['触らなければ送らない', savedVideo, [], undefined],
        ['動画を外したら空の並び', savedVideo, ['removeVideo'], []],
        ['動画 → 画像', savedVideo, ['removeVideo', 'pickImage'], [newImage.key]],
        ['画像 → 動画', savedImage, ['removeImage', 'pickVideo'], [newVideo(1)]],
        ['動画 → 別の動画', savedVideo, ['removeVideo', 'pickVideo'], [newVideo(1)]],
      ])('%s', async (_name, attached, steps, media) => {
        const mounted = await videoSetup({ post: post({ media: [attached] }) })
        expect(mounted.preview().exists()).toBe(attached.type === 'video')
        expect(mounted.thumbnails()).toHaveLength(attached.type === 'image' ? 1 : 0)

        const actions: Record<Step, () => Promise<void>> = {
          removeVideo: mounted.removeVideo,
          removeImage: () => mounted.removeImage(0),
          pickVideo: () => mounted.pickVideo(),
          pickImage: mounted.pickImage,
        }
        for (const step of steps) await actions[step]()
        expect(mounted.dirty()).toBe(steps.length > 0)
        await mounted.submit()

        expect(updated()).toHaveLength(1)
        expect(updated()[0]?.media).toEqual(media)
      })
    })

    describe('イベントの投稿', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date('2026-12-31T00:00:00Z'))
      })
      afterEach(() => vi.useRealTimers())

      it('同じ media で送る。「ふつう」から替えても動画は残る', async () => {
        const { wrapper, textarea, pickVideo, preview, submit } = await videoSetup()
        await textarea.setValue('説明')
        await pickVideo()

        await wrapper.setProps({ kind: 'event' })
        await flushPromises()
        expect(preview().exists()).toBe(true)
        await fillEvent(wrapper)
        await submit()

        expect(created()[0]).toMatchObject({
          media: [newVideo(1)],
          event: { title: '1月の読書会' },
        })
      })

      it('「イベント」から「ふつう」に替えても動画は残る', async () => {
        const { wrapper, textarea, pickVideo, preview, submit } = await videoSetup({
          kind: 'event',
        })
        await textarea.setValue('本文')
        await pickVideo()

        await wrapper.setProps({ kind: 'normal' })
        await flushPromises()
        expect(preview().exists()).toBe(true)
        await submit()

        expect(created()[0]?.media).toEqual([newVideo(1)])
        expect(created()[0]).not.toHaveProperty('event')
      })
    })

    describe('フォーカス', () => {
      it('出す場所の確認から送って動画を断られたら、見本と理由を残して「動画を外す」へ', async () => {
        vi.mocked(postsApi.createPost).mockRejectedValue(rejection(422, { media: REFUSED }))
        const {
          wrapper,
          textarea,
          pickVideo,
          preview,
          errorText,
          removeButton,
          sendDisabled,
          submit,
        } = await videoSetup({ initialGroup: openGroup })
        await textarea.setValue('確認してから動画を投稿')
        await pickVideo()
        const source = preview().attributes('src')
        expect(wrapper.find('[data-test="place-dropped"]').exists()).toBe(true)

        await submit()
        expect(postsApi.createPost).not.toHaveBeenCalled()
        const confirm = await enabledConfirmButton()
        expect(confirm.text()).toBe('投稿する')
        confirm.element.focus()
        await confirm.trigger('click')
        await flushPromises()

        expect(postsApi.createPost).toHaveBeenCalledTimes(1)
        expect(preview().attributes('src')).toBe(source)
        expect(errorText().text()).toBe(REFUSED)
        expect(sendDisabled()).toBe(true)
        expect(document.activeElement).toBe(removeButton().element)
      })

      it('外したあとは「動画」ボタンへ', async () => {
        const { pickVideo, removeButton, removeVideo, videoButton } = await videoSetup()
        await pickVideo()
        removeButton().element.focus()

        await removeVideo()

        expect(document.activeElement).toBe(videoButton().element)
      })

      it('「もう一度送る」を押したあとは「動画を外す」へ', async () => {
        videoApi.putVideo
          .mockRejectedValueOnce(new Error('cut'))
          .mockReturnValue(new Promise(() => {}))
        const { pickVideo, retryButton, retry, removeButton } = await videoSetup()
        await pickVideo()
        retryButton().element.focus()

        await retry()

        expect(document.activeElement).toBe(removeButton().element)
      })

      // 本物のブラウザは、押せなくなったボタンからフォーカスを外す（body になる）
      it.each(['投稿する', 'body'])(
        '断られたあとは「動画を外す」へ（はじめの場所=%s）',
        async (from) => {
          vi.mocked(postsApi.createPost).mockRejectedValue(rejection(422, { media: REFUSED }))
          const { textarea, button, pickVideo, removeButton, submit } = await videoSetup()
          await textarea.setValue('本文')
          await pickVideo()
          if (from === 'body') (document.activeElement as HTMLElement | null)?.blur()
          else (button.element as HTMLElement).focus()

          await submit()

          expect(document.activeElement).toBe(removeButton().element)
        },
      )

      it.each(['外す', 'もう一度送る', '断られる'])(
        'ほかの所にあれば動かさない（%s）',
        async (action) => {
          if (action === 'もう一度送る') videoApi.putVideo.mockRejectedValueOnce(new Error('cut'))
          vi.mocked(postsApi.createPost).mockRejectedValue(rejection(422, { media: REFUSED }))
          const { textarea, pickVideo, removeVideo, retry, submit, preview } = await videoSetup()
          await textarea.setValue('本文')
          await pickVideo()
          expect(preview().exists()).toBe(true)
          ;(textarea.element as HTMLTextAreaElement).focus()

          if (action === '外す') await removeVideo()
          else if (action === 'もう一度送る') await retry()
          else await submit()

          expect(document.activeElement).toBe(textarea.element)
        },
      )
    })
  })
})
