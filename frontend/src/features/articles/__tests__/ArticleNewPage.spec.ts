import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as groupsApi from '@/features/groups/groupsApi'
import * as groupEvents from '@/features/groups/groupEvents'
import { group } from '@/features/groups/__tests__/fixtures'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import ArticleNewPage from '../ArticleNewPage.vue'
import * as articlesApi from '../articlesApi'
import type { ArticleInput } from '../articlesApi'
import { articlePost } from './fixtures'
import {
  prepareArticlePage,
  openEditor,
  writeArticle,
  body,
  click,
  blocks,
  buttonNamed,
  selectImage,
  submitButton,
  textOfFirstBlock,
  deferred,
  openGroup,
  choosePlace,
  theConfirm,
  openConfirms,
} from './editorHarness'

vi.mock('@/features/groups/groupsApi')
vi.mock('@/features/comments/commentsApi')
vi.mock('@/features/posts/postsApi')
vi.mock('../articlesApi', () => ({
  createArticle: vi.fn<typeof articlesApi.createArticle>(),
  updateArticle: vi.fn<typeof articlesApi.updateArticle>(),
}))

describe('ArticleNewPage（公開）', () => {
  prepareArticlePage()
  enableAutoUnmount(afterEach)
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  async function confirmPublish() {
    await click('[data-test="submit-article"]')
    const confirm = theConfirm()
    await confirm.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
  }

  it('ログイン必須の専用ルートで空の段落1つ。下書きのボタンはあり、保存した時刻は出ない', async () => {
    const { wrapper, router } = await openEditor()
    expect(wrapper.findComponent(ArticleNewPage).exists()).toBe(true)
    expect(router.currentRoute.value.name).toBe('article-new')
    expect(router.currentRoute.value.meta).toEqual({ ownBar: true, hideFab: true })
    expect(blocks()).toHaveLength(1)
    expect(textOfFirstBlock()).toBe('')
    expect(body().get<HTMLInputElement>('input[name="title"]').element.value).toBe('')
    expect(body().text()).toContain('下書き保存')
    expect(body().text()).toContain('下書きの一覧')
    expect(body().text()).not.toContain('に保存')
    expect(body().get('form').attributes('novalidate')).toBeDefined()
    expect(
      body()
        .findAll('form button')
        .every((b) => b.attributes('type') === 'button'),
    ).toBe(true)
  })
  it('入力の誤りでは確認を出さず、API を呼ばない。題名の Enter も公開しない', async () => {
    await openEditor()
    await click('[data-test="submit-article"]')
    expect(body().text()).toContain('題名を入力してください')
    expect(body().text()).toContain('本文を入力してください')
    expect(openConfirms()).toHaveLength(0)
    expect(articlesApi.createArticle).not.toHaveBeenCalled()
    await writeArticle()
    await body().get('input[name="title"]').trigger('keydown', { key: 'Enter' })
    await body().get('form').trigger('submit')
    expect(openConfirms()).toHaveLength(0)
    expect(articlesApi.createArticle).not.toHaveBeenCalled()
  })
  it('B-06：異なるハッシュタグが101個なら、エラーを出して公開確認を開かない', async () => {
    await openEditor()
    const tags = Array.from({ length: 101 }, (_, index) => `#a${index + 1}`).join(' ')
    await writeArticle('題名', tags)

    await click('[data-test="submit-article"]')

    const confirms = openConfirms()
    try {
      expect(articlesApi.createArticle).not.toHaveBeenCalled()
      expect(confirms).toHaveLength(0)
      expect(body().get('[data-test="blocks-error"]').text()).toBe(
        'ハッシュタグは1つの記事に100個までです',
      )
    } finally {
      // 現行の画面が確認を開いた場合も、Vuetify の DOM を片づけてからスタブを外す。
      await confirms[0]?.get('[data-test="cancel"]').trigger('click')
      await flushPromises()
    }
  })

  it('確認は自分のタイムラインと示し、キャンセルでは送らず公開するへフォーカスを戻す', async () => {
    await openEditor()
    await writeArticle()
    await click('[data-test="submit-article"]')
    expect(theConfirm().text()).toContain(
      'この記事を公開しますか？（出す場所：自分のタイムライン）',
    )
    await theConfirm().get('[data-test="cancel"]').trigger('click')
    await flushPromises()
    expect(articlesApi.createArticle).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(document.activeElement).toBe(submitButton().element))
  })
  it.each([false, true])(
    '公開は1回だけ送り、場所と成功の文・created・置きかえを確認（グループ=%s）',
    async (inside) => {
      if (inside) vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
      const { router, events, snackbar } = await openEditor(
        inside ? '/articles/new?group=5' : '/articles/new',
      )
      const replace = vi.spyOn(router, 'replace')
      const pending = deferred<postsApi.Post>()
      vi.mocked(articlesApi.createArticle).mockReturnValue(pending.promise)
      await writeArticle()
      await click('[data-test="submit-article"]')
      const confirm = theConfirm()
      expect(confirm.text()).toContain(
        `出す場所：${inside ? openGroup.name : '自分のタイムライン'}`,
      )
      await confirm.get('[data-test="confirm"]').trigger('click')
      await flushPromises()
      await confirm.get('[data-test="confirm"]').trigger('click')
      expect(articlesApi.createArticle).toHaveBeenCalledTimes(1)
      expect(articlesApi.createArticle).toHaveBeenCalledWith({
        title: '題名',
        headerImageKey: null,
        bookId: null,
        blocks: [{ type: 'paragraph', text: '本文' }],
        groupId: inside ? 5 : null,
        requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
      })
      expect(Object.hasOwn(vi.mocked(articlesApi.createArticle).mock.calls[0]![0], 'groupId')).toBe(
        true,
      )
      expect(openConfirms()).toHaveLength(1)
      const saved = articlePost({ id: 42, group: inside ? openGroup : null })
      pending.resolve(saved)
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/posts/42'))
      expect(replace).toHaveBeenCalledWith('/posts/42')
      expect(events).toEqual([{ type: 'created', post: saved }])
      expect(snackbar.message).toBe(inside ? 'SF 読書会に記事を公開しました' : '記事を公開しました')
      expect(openConfirms()).toHaveLength(0)
    },
  )
  it('確認を開く間にグループが読み終わって外れても、確認に見せたグループへ送る', async () => {
    const pending = deferred<groupsApi.GroupOption[]>()
    vi.mocked(groupsApi.fetchPostableGroups).mockReturnValue(pending.promise)
    await openEditor('/articles/new?group=5')
    await writeArticle()
    await click('[data-test="submit-article"]')
    expect(theConfirm().text()).toContain('出す場所：SF 読書会')
    pending.resolve([])
    await flushPromises()
    expect(body().text()).toContain('自分のタイムライン')
    await theConfirm().get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    expect(articlesApi.createArticle).toHaveBeenCalledWith(expect.objectContaining({ groupId: 5 }))
  })
  it('通信切れのあと同じ内容は同じ requestKey、本文を変えたら別の requestKey', async () => {
    vi.mocked(articlesApi.createArticle).mockRejectedValue(
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
    )
    await openEditor()
    await writeArticle()
    await confirmPublish()
    for (const changed of [false, true]) {
      if (changed) await body().get('textarea[name="blocks.0"]').setValue('直した本文')
      // 失敗後に残る確認を閉じて、同じ操作で再送する。
      if (openConfirms().length) await theConfirm().get('[data-test="cancel"]').trigger('click')
      await flushPromises()
      await confirmPublish()
    }
    const keys = vi
      .mocked(articlesApi.createArticle)
      .mock.calls.map(
        ([input]: [ArticleInput & { groupId: number | null; requestKey: string }]) =>
          input.requestKey,
      )
    expect(keys).toHaveLength(3)
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[1])
  })
  it('blocks.1 の422を2つ目へ出し、入れ替えたあとも同じ ID に付ける', async () => {
    vi.mocked(articlesApi.createArticle).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '誤り', {
        'blocks.1': '見出しは100文字以内で入力してください',
      }),
    )
    await openEditor()
    await writeArticle()
    await click('[data-test="add-heading"]')
    await body().get('input[name="blocks.1"]').setValue('二つ目')
    const id = blocks()[1]!.attributes('data-block-id')
    await confirmPublish()
    if (openConfirms().length) await theConfirm().get('[data-test="cancel"]').trigger('click')
    await flushPromises()
    expect(blocks()[0]!.text()).not.toContain('見出しは100文字以内で入力してください')
    expect(blocks()[1]!.text()).toContain('見出しは100文字以内で入力してください')
    await blocks()[1]!.get('[data-test="move-up"]').trigger('click')
    await flushPromises()
    expect(blocks()[0]!.attributes('data-block-id')).toBe(id)
    expect(blocks()[0]!.text()).toContain('見出しは100文字以内で入力してください')
    expect(blocks()[1]!.text()).not.toContain('見出しは100文字以内で入力してください')
  })
  it('見出し画像の422は画像の所に出し、選び直すと消す', async () => {
    const message = '画像・動画が見つかりません。選び直してください'
    vi.mocked(articlesApi.createArticle).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '誤り', { headerImageKey: message }),
    )
    await openEditor()
    await writeArticle()
    await buttonNamed('＋ 見出し画像を選ぶ').trigger('click')
    await selectImage()
    await confirmPublish()
    if (openConfirms().length) await theConfirm().get('[data-test="cancel"]').trigger('click')
    await flushPromises()
    expect(body().text()).toContain(message)
    const pick = buttonNamed('画像を変える')
    await vi.waitFor(() => expect(document.activeElement).toBe(pick.element))
    await pick.trigger('click')
    await selectImage()
    expect(body().text()).not.toContain(message)
  })
  it('409 は場所を読み直して赤い文を出し、本文を残して自動再送しない', async () => {
    const refused = vi.spyOn(groupEvents, 'emitGroupRefused')
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
    vi.mocked(articlesApi.createArticle).mockRejectedValue(
      new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
    )
    await openEditor('/articles/new?group=5')
    await writeArticle()
    const reads = vi.mocked(groupsApi.fetchPostableGroups).mock.calls.length
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([])
    await confirmPublish()
    expect(groupsApi.fetchPostableGroups).toHaveBeenCalledTimes(reads + 1)
    expect(body().text()).toContain('このグループには投稿できません')
    expect(body().get('[data-test="place-dropped"]').classes()).toContain('shown')
    expect(textOfFirstBlock()).toBe('本文')
    expect(articlesApi.createArticle).toHaveBeenCalledTimes(1)
    expect(refused).toHaveBeenCalledExactlyOnceWith(5)
  })
  it.each([
    [500, 'INTERNAL_ERROR', SAVE_FAILED_MESSAGE],
    [null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE],
  ] as const)('%s の失敗は帯の下に出し、題名と本文を残す', async (status, code, message) => {
    vi.mocked(articlesApi.createArticle).mockRejectedValue(
      new ApiError(status, code, status === 500 ? '内部の文' : message),
    )
    await openEditor()
    await writeArticle()
    await confirmPublish()
    expect(body().text()).toContain(message)
    expect(body().text()).not.toContain('内部の文')
    const alert = body()
      .findAll('[role="alert"]')
      .find((a) => a.text().includes(message))!
    expect(
      alert.element.compareDocumentPosition(body().get('input[name="title"]').element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(textOfFirstBlock()).toBe('本文')
    expect(body().get<HTMLInputElement>('input[name="title"]').element.value).toBe('題名')
  })
  it('画像送信中は公開とほかの画像選択を止め、画像を選ばず閉じたら何も足さない', async () => {
    await openEditor()
    await click('[data-test="add-image"]')
    await selectImage(null)
    expect(blocks()).toHaveLength(1)
    const pending = deferred<{ key: string; url: string }>()
    vi.mocked(postsApi.uploadImage).mockReturnValue(pending.promise)
    await click('[data-test="add-image"]')
    await selectImage()
    expect(blocks()).toHaveLength(2)
    expect(submitButton().element.disabled).toBe(true)
    expect(body().get('[data-test="add-image"]').attributes('disabled')).toBeDefined()
    expect(buttonNamed('＋ 見出し画像を選ぶ').attributes('disabled')).toBeDefined()
    pending.resolve({ key: 'temporary/new', url: 'https://s3.example/new' })
    await flushPromises()
    expect(submitButton().element.disabled).toBe(false)
  })
  it('本文10,001文字は公開を止め、題名と本文をコードポイントで数える', async () => {
    await openEditor()
    await writeArticle('😀'.repeat(12), '𠮷'.repeat(10_001))
    expect(body().get('[data-test="title-count"]').text()).toBe('12/100')
    expect(body().get('[data-test="body-count"]').text()).toBe('本文 10,001 / 10,000')
    expect(submitButton().element.disabled).toBe(true)
    await body().get('textarea[name="blocks.0"]').setValue('𠮷'.repeat(10_000))
    expect(submitButton().element.disabled).toBe(false)
  })
  it('プレビューへ行って戻っても書きかけが残り、ハッシュタグで離れる前は確認する', async () => {
    const { router } = await openEditor()
    await writeArticle('題名', '本文 #読書会')
    await click('[data-test="toggle-preview"]')
    expect(body().get('[data-test="article-body"]').text()).toContain('本文 #読書会')
    await click('[data-test="toggle-preview"]')
    expect(textOfFirstBlock()).toBe('本文 #読書会')
    await click('[data-test="toggle-preview"]')
    await body().get('[data-test="article-body"] a').trigger('click')
    await flushPromises()
    expect(theConfirm().text()).toContain('保存していない変更があります。破棄しますか？')
    expect(router.currentRoute.value.path).toBe('/articles/new')
    await theConfirm().get('[data-test="cancel"]').trigger('click')
  })
  it('B-04：離脱確認の「破棄する」ボタンは赤色で表示する', async () => {
    const { router } = await openEditor()
    await writeArticle('題名', '本文 #読書会')
    await click('[data-test="toggle-preview"]')
    await body().get('[data-test="article-body"] a').trigger('click')
    await flushPromises()

    const confirm = theConfirm()
    try {
      expect(confirm.text()).toContain('保存していない変更があります。破棄しますか？')
      expect(router.currentRoute.value.path).toBe('/articles/new')
      const discard = confirm.get('[data-test="confirm"]')
      expect(discard.text()).toBe('破棄する')
      expect(discard.classes()).toContain('bg-error')
    } finally {
      await confirm.get('[data-test="cancel"]').trigger('click')
      await flushPromises()
    }
  })

  it.each(['member', 'owner', null, '404', '500'] as const)(
    '?group=5 の結果 %s を区別する',
    async (result) => {
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
      if (result === '404' || result === '500')
        vi.mocked(groupsApi.fetchGroup).mockRejectedValue(
          new ApiError(
            result === '404' ? 404 : 500,
            result === '404' ? 'GROUP_NOT_FOUND' : 'INTERNAL_ERROR',
            '失敗',
          ),
        )
      else vi.mocked(groupsApi.fetchGroup).mockResolvedValue(group({ myStatus: result }))
      const { wrapper } = await openEditor('/articles/new?group=5', result !== '500')
      expect(wrapper.findComponent(ArticleNewPage).exists()).toBe(true)
      expect(groupsApi.fetchGroup).toHaveBeenCalledExactlyOnceWith(5, { verifyUser: true })
      const expected =
        result === '500'
          ? '読み込みに失敗しました'
          : result === null || result === '404'
            ? 'このグループには投稿できません。「自分のタイムライン」に戻しました。ログインしている人全員が見られます'
            : 'SF 読書会'
      expect(body().text()).toContain(expected)
      expect(body().find('input[name="title"]').exists()).toBe(result !== '500')
      expect(body().find('[data-test="close-editor"]').exists()).toBe(true)
      expect(result !== '500' || body().text().includes('もう一度読み込む')).toBe(true)
    },
  )
  it('数字でない group は API を呼ばず、自分のタイムラインから始める', async () => {
    await openEditor('/articles/new?group=abc')
    expect(groupsApi.fetchGroup).not.toHaveBeenCalled()
    await writeArticle()
    await confirmPublish()
    expect(articlesApi.createArticle).toHaveBeenCalledWith(
      expect.objectContaining({ groupId: null }),
    )
  })
  it.each(['group', 'page'] as const)(
    '前のグループの返事を待つ間に %s を変えたら古い返事を使わない',
    async (destination) => {
      const pending = deferred<groupsApi.Group>()
      vi.mocked(groupsApi.fetchGroup).mockReturnValueOnce(pending.promise)
      vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([
        { ...openGroup, id: 8, name: '次の会' },
      ])
      const { router } = await openEditor('/articles/new?group=5', false)
      expect(body().find('[data-test="close-editor"]').exists()).toBe(true)
      vi.mocked(groupsApi.fetchGroup).mockResolvedValue(
        group({ id: 8, name: '次の会', myStatus: 'member' }),
      )
      await router.push(destination === 'group' ? '/articles/new?group=8' : '/search')
      await flushPromises()
      pending.resolve(group({ name: '古い秘密の会', myStatus: 'member' }))
      await flushPromises()
      expect(body().text()).not.toContain('古い秘密の会')
      await vi.waitFor(() =>
        expect(body().find('input[name="title"]').exists()).toBe(destination === 'group'),
      )
      expect(destination !== 'group' || body().text().includes('次の会')).toBe(true)
    },
  )
  it('変えていない画面からは確認せず離れる', async () => {
    const { router } = await openEditor()
    await router.push('/search')
    expect(router.currentRoute.value.path).toBe('/search')
    expect(openConfirms()).toHaveLength(0)
  })
  it.each(['/search', '/articles/new?group=5'])(
    '書きかけから %s へは確認し、キャンセルなら内容を保つ',
    async (destination) => {
      const { router } = await openEditor()
      await writeArticle()
      const navigation = router.push(destination)
      await flushPromises()
      expect(theConfirm().text()).toContain('保存していない変更があります。破棄しますか？')
      await theConfirm().get('[data-test="cancel"]').trigger('click')
      await navigation
      expect(router.currentRoute.value.fullPath).toBe('/articles/new')
      expect(textOfFirstBlock()).toBe('本文')
      const discard = router.push(destination)
      await flushPromises()
      await theConfirm().get('[data-test="confirm"]').trigger('click')
      await discard
      expect(router.currentRoute.value.fullPath).toBe(destination)
    },
  )
  it('ログアウトでは書きかけの確認を出さない', async () => {
    const { router, auth } = await openEditor()
    await writeArticle()
    auth.user = null
    await router.push('/login')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(openConfirms()).toHaveLength(0)
  })
  it('公開の返事より先に離れたら、文と知らせだけで行き先を変えない', async () => {
    const pending = deferred<postsApi.Post>()
    vi.mocked(articlesApi.createArticle).mockReturnValue(pending.promise)
    const { router, snackbar, events } = await openEditor()
    await writeArticle()
    await confirmPublish()
    const leaving = router.push('/search')
    await flushPromises()
    const leaveDialog = body()
      .findAll('[role="dialog"]')
      .find((d) => d.text().includes('保存していない変更があります。破棄しますか？'))!
    await leaveDialog.get('[data-test="confirm"]').trigger('click')
    await leaving
    const saved = articlePost({ id: 42 })
    pending.resolve(saved)
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/search')
    expect(snackbar.message).toBe('記事を公開しました')
    expect(events).toEqual([{ type: 'created', post: saved }])
  })
  it('足す・動かす・消す・戻すのあと、操作の続きへフォーカスを戻す', async () => {
    await openEditor()
    await click('[data-test="add-heading"]')
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(body().get('input[name="blocks.1"]').element),
    )
    await body().get('input[name="blocks.1"]').setValue('見出し')
    await blocks()[1]!.get('[data-test="move-up"]').trigger('click')
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(blocks()[0]!.get('[data-test="move-down"]').element),
    )
    await blocks()[0]!.get('[data-test="remove-block"]').trigger('click')
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(body().get('[data-test="restore-block"]').element),
    )
    expect(body().get('[data-test="removed-block"]').text()).toContain('見出しを消しました')
    await click('[data-test="restore-block"]')
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(body().get('input[name="blocks.0"]').element),
    )
    expect(body().get<HTMLInputElement>('input[name="blocks.0"]').element.value).toBe('見出し')
  })
  it('出す場所を画面から選び直すと、その番号で確認し公開する', async () => {
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
    const { wrapper } = await openEditor()
    await choosePlace(wrapper, openGroup.name)
    await writeArticle()
    await confirmPublish()
    expect(articlesApi.createArticle).toHaveBeenCalledWith(expect.objectContaining({ groupId: 5 }))
  })
  it('下書きを保存していない公開には draftId を付けない', async () => {
    await openEditor()
    await writeArticle()
    await confirmPublish()
    expect(articlesApi.createArticle).toHaveBeenCalledTimes(1)
    expect(Object.hasOwn(vi.mocked(articlesApi.createArticle).mock.calls[0]![0], 'draftId')).toBe(
      false,
    )
  })

  // グループが外れているときは、全員に公開することを強い文で確かめる
  const strong = (name: string) =>
    `${name}には公開できません。自分のタイムラインに公開すると、ログインしている人全員が見られます。公開しますか？`
  it.each([
    ['一覧にない', '「SF 読書会」'],
    ['メンバーでない', '「SF 読書会」'],
    ['グループが404', '選んでいたグループ'],
  ] as const)('外れているとき（%s）は、強い確認の文', async (source, name) => {
    if (source === 'メンバーでない')
      vi.mocked(groupsApi.fetchGroup).mockResolvedValue(group({ myStatus: null }))
    if (source === 'グループが404')
      vi.mocked(groupsApi.fetchGroup).mockRejectedValue(
        new ApiError(404, 'GROUP_NOT_FOUND', '失敗'),
      )
    const { router } = await openEditor('/articles/new?group=5')
    await writeArticle()
    await click('[data-test="submit-article"]')
    expect(theConfirm().text()).toContain(strong(name))
    expect(theConfirm().text()).not.toContain('この記事を公開しますか？')
    await theConfirm().get('[data-test="confirm"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/posts/42'))
    expect(articlesApi.createArticle).toHaveBeenCalledWith(
      expect.objectContaining({ groupId: null }),
    )
  })
  it('外れたあとグループを選び直せば、今の確認の文', async () => {
    vi.mocked(groupsApi.fetchGroup).mockResolvedValue(group({ myStatus: null }))
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([
      { ...openGroup, id: 8, name: '次の会' },
    ])
    const { wrapper, router } = await openEditor('/articles/new?group=5')
    await choosePlace(wrapper, '次の会')
    await writeArticle()
    await click('[data-test="submit-article"]')
    expect(theConfirm().text()).toContain('この記事を公開しますか？（出す場所：次の会）')
    expect(theConfirm().text()).not.toContain('には公開できません')
    await theConfirm().get('[data-test="confirm"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/posts/42'))
  })

  // プレビューの間は書く欄が隠れるので、外れたら書く欄へ戻して赤い字を見せる
  function expectDroppedIsVisible() {
    expect(body().find('[data-test="article-body"]').exists()).toBe(false)
    expect(body().get('input[name="title"]').isVisible()).toBe(true)
    expect(body().get('[data-test="place-dropped"]').isVisible()).toBe(true)
    expect(body().get('[data-test="toggle-preview"]').text()).toBe('プレビュー')
  }
  it('プレビューから公開して409で外れたら、書く欄に戻って赤い字が見える', async () => {
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([openGroup])
    vi.mocked(articlesApi.createArticle).mockRejectedValue(
      new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
    )
    await openEditor('/articles/new?group=5')
    await writeArticle()
    await click('[data-test="toggle-preview"]')
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([])
    await confirmPublish()
    expect(articlesApi.createArticle).toHaveBeenCalledTimes(1)
    expectDroppedIsVisible()
  })
  it('場所の読み込み中にプレビューへ移ってから外れても、書く欄に戻る', async () => {
    const pending = deferred<groupsApi.GroupOption[]>()
    vi.mocked(groupsApi.fetchPostableGroups).mockReturnValue(pending.promise)
    await openEditor('/articles/new?group=5')
    await writeArticle()
    await click('[data-test="toggle-preview"]')
    expect(body().get('input[name="title"]').isVisible()).toBe(false)
    pending.resolve([])
    await flushPromises()
    expectDroppedIsVisible()
  })
})
