import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as followApi from '@/features/follows/followApi'
import * as postsApi from '@/features/posts/postsApi'
import PostForm from '@/features/posts/PostForm.vue'
import { emitPostEvent } from '@/features/posts/postEvents'
import { useComposerStore } from '@/features/posts/composerStore'
import { usePostLikeStore } from '@/features/likes/postLikeStore'
import { post } from '../../posts/__tests__/fixtures'
import { eventSummary } from '../../events/__tests__/fixtures'
import { useFollowStore } from '@/features/follows/followStore'
import UserListItem from '@/features/follows/UserListItem.vue'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { usePageTitleStore } from '@/shared/layout/pageTitleStore'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import type { CursorPage } from '@/shared/useCursorList'
import { user } from '../../follows/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import * as groupsApi from '../groupsApi'
import { group, member } from './fixtures'
import { mockRepostRequests, expectReposts } from '../../posts/__tests__/repostHelpers'

vi.mock('../groupsApi')
vi.mock('@/features/follows/followApi')
vi.mock('@/features/posts/postsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/posts/postsApi')>()),
  fetchGroupPosts:
    vi.fn<(id: number, cursor: string | null) => Promise<CursorPage<postsApi.Post>>>(),
  fetchGroupEvents:
    vi.fn<(id: number, cursor: string | null) => Promise<CursorPage<postsApi.Post>>>(),
  createPost: vi.fn<typeof postsApi.createPost>(),
}))

const fetchGroup = vi.mocked(groupsApi.fetchGroup)
const fetchMembers = vi.mocked(groupsApi.fetchGroupMembers)
const joinGroup = vi.mocked(groupsApi.joinGroup)
const leaveGroup = vi.mocked(groupsApi.leaveGroup)

type Members = CursorPage<groupsApi.GroupMember>
const page = (items: groupsApi.GroupMember[], nextCursor: string | null = null): Members => ({
  items,
  nextCursor,
})

const owner = member({
  user: user({ id: 3, username: 'suzu', displayName: '鈴木' }),
  isOwner: true,
})
const hanako = member()

const NOT_FOUND = 'このグループは見つかりません'
const LOCKED = 'このグループの投稿はメンバーだけが見られます'

const action = () => body().find('[data-test="group-action"]')
const rows = () => body().findAll('[data-test="member"]')
const names = () =>
  rows()
    .map((row) => row.text())
    .join(' ')

const membersOnly = () => new ApiError(409, 'GROUP_MEMBERS_ONLY', LOCKED)
const groupNotFound = () => new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND)

function visibleText(text: string) {
  expect(body().text()).toContain(text)
}
function elementPresent(selector: string, present: boolean) {
  expect(body().find(selector).exists()).toBe(present)
}
function composerText(text: string) {
  expect(body().get<HTMLTextAreaElement>('textarea[name="content"]').element.value).toBe(text)
}
function focusOnAction() {
  expect(document.activeElement).toBe(action().element)
}

// 返事を待たせておくための Promise
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

async function open(values: Partial<groupsApi.Group> = {}) {
  fetchGroup.mockResolvedValue(group(values))
  const mounted = await mountScreen('/groups/5?tab=members')
  const snackbar = useSnackbarStore(mounted.pinia)
  // メンバーの行のフォローのボタンも確認のダイアログを持つので、退会の方を選ぶ
  const leaveConfirm = () =>
    mounted.wrapper
      .findAllComponents(ConfirmDialog)
      .find((dialog) => dialog.props('confirmLabel') === '退会する')
  return { ...mounted, snackbar, leaveConfirm }
}

// 立場のボタンを押す。退会だけは、確認の「退会する」まで押す
async function press(kind: 'join' | 'request' | 'withdraw' | 'leave') {
  await click('[data-test="group-action"]')
  if (kind === 'leave') await click('[data-test="confirm"]')
}

describe('GroupPage（S-12 グループのページ）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([])
    stubBrowserForVuetify()
    fetchMembers.mockResolvedValue(page([owner, hanako]))
    vi.mocked(postsApi.fetchGroupPosts).mockResolvedValue({ items: [], nextCursor: null })
    vi.mocked(postsApi.fetchGroupEvents).mockResolvedValue({ items: [], nextCursor: null })
    vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('記事を書く入口', () => {
    it.each(['cancel', 'escape'] as const)(
      '書きかけの確認を %s で閉じると記事を書くボタンへフォーカスを戻す',
      async (answer) => {
        vi.stubGlobal('innerWidth', 1280)
        const { router } = await open({ myStatus: 'member' })
        await body().get('textarea[name="content"]').setValue('残す書きかけ')
        await click('[data-test="write-group-article"]')
        const dialog = body().get(
          '.article-confirm [role="dialog"], [role="dialog"].article-confirm',
        )
        const cancel = dialog.get<HTMLButtonElement>('[data-test="cancel"]')
        // Vuetify は最前面のダイアログを次のタイマーで確定する。
        await new Promise((resolve) => setTimeout(resolve, 0))
        cancel.element.focus()
        if (answer === 'cancel') await cancel.trigger('click')
        else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await vi.waitFor(() =>
          expect(document.activeElement).toBe(
            body().get('[data-test="write-group-article"]').element,
          ),
        )
        expect(router.currentRoute.value.path).toBe('/groups/5')
        composerText('残す書きかけ')
      },
    )
    it.each(['member', 'owner'] as const)(
      '%s は現在のグループの記事を書く画面へ移る',
      async (myStatus) => {
        vi.stubGlobal('innerWidth', 1280)
        const { router } = await open({ myStatus })
        await click('[data-test="write-group-article"]')
        await vi.waitFor(() =>
          expect(router.currentRoute.value.fullPath).toBe('/articles/new?group=5'),
        )
      },
    )
    it.each(['discard', 'cancel'] as const)(
      '上の欄の書きかけを確かめて %s に従う',
      async (answer) => {
        vi.stubGlobal('innerWidth', 1280)
        const { router } = await open({ myStatus: 'member' })
        await body().get('textarea[name="content"]').setValue('グループの書きかけ')
        await click('[data-test="write-group-article"]')
        expect(body().text()).toContain('編集内容を破棄しますか？')
        expect(router.currentRoute.value.path).toBe('/groups/5')
        const confirm = body()
          .findAll('[role="dialog"]')
          .find((d) => d.text().includes('編集内容を破棄しますか？'))!
        await confirm
          .get(`[data-test="${answer === 'discard' ? 'confirm' : 'cancel'}"]`)
          .trigger('click')
        await flushPromises()
        await vi.waitFor(() =>
          expect(router.currentRoute.value.fullPath).toBe(
            answer === 'discard' ? '/articles/new?group=5' : '/groups/5?tab=members',
          ),
        )
        if (answer === 'cancel') composerText('グループの書きかけ')
      },
    )
  })

  describe('リポストのボタン', () => {
    beforeEach(() => mockRepostRequests())
    afterEach(() => vi.restoreAllMocks())
    it.each(['posts', 'events'] as const)(
      '%sで読み直した値で、覚えていた色と数を上書きする',
      async (tab) => {
        fetchGroup.mockImplementation(async (id) => group({ id, myStatus: 'member' }))
        const read = vi.mocked(
          tab === 'posts' ? postsApi.fetchGroupPosts : postsApi.fetchGroupEvents,
        )
        const target = () =>
          post({
            id: 7,
            group: { id: 5, name: 'SF 読書会', joinPolicy: 'open' },
            type: tab === 'events' ? 'event' : 'normal',
            event: tab === 'events' ? eventSummary() : null,
            repostCount: 2,
          })
        read.mockResolvedValue({ items: [target()], nextCursor: null })
        const { wrapper, router } = await mountScreen(`/groups/5?tab=${tab}`)
        await click('[data-test="repost"]')
        expectReposts(wrapper, 3, true)
        read
          .mockResolvedValueOnce({ items: [], nextCursor: null })
          .mockResolvedValue({ items: [post({ ...target(), repostCount: 8 })], nextCursor: null })
        await router.push(`/groups/6?tab=${tab}`)
        await flushPromises()
        await router.push(`/groups/5?tab=${tab}`)
        await flushPromises()
        expect(read).toHaveBeenLastCalledWith(5, null)
        expectReposts(wrapper, 8, false)
      },
    )
  })

  describe('#111：タブ・入力欄・一覧の受け渡し', () => {
    const tabs = ['posts', 'events', 'members'] as const
    type Tab = (typeof tabs)[number]
    const reads = {
      posts: vi.mocked(postsApi.fetchGroupPosts),
      events: vi.mocked(postsApi.fetchGroupEvents),
      members: fetchMembers,
    }
    const fixed = { id: 5, name: 'SF 読書会', joinPolicy: 'approval' as const }
    const joined = group({ ...fixed, myStatus: 'member' })
    const removed = group({ ...fixed, myStatus: null })
    const secretPost = post({ id: 101, content: '秘密の投稿本文', group: fixed })
    const secretEvent = post({
      id: 102,
      type: 'event',
      content: '秘密のイベント本文',
      group: fixed,
      event: eventSummary(),
    })
    const items = { posts: [secretPost], events: [secretEvent], members: [hanako] }
    const empty = { items: [], nextCursor: null }
    const reloadId = (tab: Tab) => (tab === 'members' ? 'reload-members' : `reload-group-${tab}`)
    async function openTab(tab: string = 'posts', values: Partial<groupsApi.Group> = {}) {
      fetchGroup.mockResolvedValue(group({ ...joined, ...values }))
      return mountScreen(`/groups/5${tab ? `?tab=${tab}` : ''}`)
    }
    async function select(tab: Tab) {
      await click(`#group-tab-${tab}`)
    }
    async function more(wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) {
      wrapper.getComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
    }
    function seeded() {
      reads.posts.mockResolvedValue({ items: items.posts, nextCursor: 'next' })
      reads.events.mockResolvedValue({ items: items.events, nextCursor: 'next' })
      reads.members.mockResolvedValue(page(items.members, 'next'))
    }
    async function allTabs() {
      seeded()
      const mounted = await openTab()
      for (const tab of tabs) {
        await select(tab)
        expect(body().text()).toContain(
          tab === 'posts' ? secretPost.content : tab === 'events' ? secretEvent.content : '花子',
        )
      }
      return mounted
    }
    function noSecrets() {
      for (const text of [secretPost.content, secretEvent.content, '花子'])
        expect(body().text()).not.toContain(text)
    }
    const readCalls = () => tabs.map((tab) => reads[tab].mock.calls.length)

    describe('実装後の境界の追加確認', () => {
      it.each(['list', 'composer'] as const)(
        '古い $s のグループ再確認は、あとで見られないと分かった状態を戻さない',
        async (source) => {
          const { wrapper } = await allTabs()
          const late = deferred<groupsApi.Group>()
          fetchGroup.mockReturnValueOnce(late.promise).mockResolvedValue(removed)
          vi.mocked(postsApi.createPost).mockRejectedValue(
            new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
          )
          await body().get('textarea[name="content"]').setValue('残す書きかけ')
          reads.members.mockRejectedValueOnce(membersOnly())
          const submit = async () => {
            await wrapper.getComponent(PostForm).get('form').trigger('submit')
            await flushPromises()
          }
          if (source === 'list') {
            await more(wrapper)
            await submit()
          } else {
            await submit()
            await more(wrapper)
          }
          expect(fetchGroup).toHaveBeenCalledTimes(3)
          expect(body().text()).toContain(LOCKED)
          noSecrets()
          late.resolve(joined)
          await flushPromises()
          expect(body().text()).toContain(LOCKED)
          expect(body().find('#group-tabpanel').exists()).toBe(false)
          expect(action().text()).toBe('参加を申請する')
          noSecrets()
        },
      )

      it.each(
        tabs.flatMap((tab) =>
          (['first', 'more'] as const).flatMap((when) =>
            (['success', 'failure'] as const).map((result) => ({ tab, when, result })),
          ),
        ),
      )(
        '$tab $when の古い $result は、見られなくなったあとに中身や再確認を戻さない',
        async ({ tab, when, result }) => {
          const late = deferred<CursorPage<postsApi.Post> & Members>()
          seeded()
          if (when === 'first') reads[tab].mockReturnValueOnce(late.promise)
          const mounted = await openTab(tab)
          if (when === 'more') {
            reads[tab].mockReturnValueOnce(late.promise)
            await more(mounted.wrapper)
          }
          expect(reads[tab]).toHaveBeenCalledTimes(when === 'first' ? 1 : 2)
          for (const other of tabs.filter((key) => key !== tab)) await select(other)
          fetchGroup.mockResolvedValue(removed)
          vi.mocked(postsApi.createPost).mockRejectedValue(
            new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
          )
          await body().get('textarea[name="content"]').setValue('コピー用の文')
          await mounted.wrapper.getComponent(PostForm).get('form').trigger('submit')
          await flushPromises()
          expect(body().text()).toContain(LOCKED)
          noSecrets()
          if (result === 'success')
            late.resolve({ items: items[tab], nextCursor: null } as CursorPage<postsApi.Post> &
              Members)
          else late.reject(membersOnly())
          await flushPromises()
          noSecrets()
          expect(fetchGroup).toHaveBeenCalledTimes(2)
          expect(body().find('#group-tabpanel').exists()).toBe(false)
          for (const key of tabs) reads[key].mockResolvedValue(empty)
          joinGroup.mockResolvedValue(joined)
          await press('request')
          for (const key of tabs) {
            await select(key)
            noSecrets()
          }
          expect(body().text()).not.toContain('読み込みに失敗しました')
        },
      )

      it.each([false, true])(
        '退会確認前に外れていたとき、書きかけ=%s の欄だけ残してイベントの道具は消す',
        async (dirty) => {
          await allTabs()
          if (dirty) await body().get('textarea[name="content"]').setValue('コピーできる文')
          fetchGroup.mockResolvedValue(removed)
          await click('[data-test="group-action"]')
          expect(leaveGroup).not.toHaveBeenCalled()
          expect(body().find('[data-test="group-composer"]').exists()).toBe(dirty)
          expect(body().find('[data-test="open-group-event"]').exists()).toBe(false)
          expect(body().text()).toContain(LOCKED)
          noSecrets()
          if (dirty) composerText('コピーできる文')
        },
      )

      it('退会確認前の失敗をボタンの下へ出し、次に押すと返事を待つ間から消す', async () => {
        await openTab()
        fetchGroup.mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', '失敗'))
        await click('[data-test="group-action"]')
        const alert = body().get('.head [role="alert"]')
        expect(alert.text()).toBe('読み込みに失敗しました')
        expect(
          action().element.compareDocumentPosition(alert.element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        const late = deferred<groupsApi.Group>()
        fetchGroup.mockReturnValueOnce(late.promise)
        await click('[data-test="group-action"]')
        expect(body().find('.head [role="alert"]').exists()).toBe(false)
        expect(action().attributes('disabled')).toBeDefined()
        late.resolve(joined)
        await flushPromises()
        expect(body().find('.head [role="alert"]').exists()).toBe(false)
        expect(body().get('[data-test="confirm"]').text()).toBe('退会する')
        expect(leaveGroup).not.toHaveBeenCalled()
      })
    })

    it.each(['', 'posts', 'unknown', 'events', 'members'])(
      'URL tab=%s は指定のタブだけ読む',
      async (value) => {
        await openTab(value)
        const active = value === 'events' || value === 'members' ? value : 'posts'
        for (const tab of tabs) {
          const button = body().get(`#group-tab-${tab}`)
          expect(button.attributes('role')).toBe('tab')
          expect(button.attributes('aria-selected')).toBe(String(tab === active))
          expect(button.attributes('aria-controls')).toBe('group-tabpanel')
          expect(reads[tab]).toHaveBeenCalledTimes(tab === active ? 1 : 0)
        }
        expect(body().get('#group-tabpanel').attributes('aria-labelledby')).toBe(
          `group-tab-${active}`,
        )
        expect(body().find('h2#group-members').exists()).toBe(false)
      },
    )
    it('タブは replace で URL を替え、投稿は tab を消す。読み直さずに戻れる', async () => {
      const { router } = await openTab()
      const replace = vi.spyOn(router, 'replace')
      await select('events')
      expect(router.currentRoute.value.query.tab).toBe('events')
      await select('members')
      expect(router.currentRoute.value.query.tab).toBe('members')
      await select('posts')
      expect(router.currentRoute.value.query).not.toHaveProperty('tab')
      expect(replace).toHaveBeenCalledTimes(3)
      expect(readCalls()).toEqual([1, 1, 1])
    })
    it.each(['posts', 'events', 'members'])(
      '別画面へ移る途中の tab=%s では一覧を読まない',
      async (tab) => {
        const { router } = await openTab('members')
        const calls = readCalls()
        await router.push(`/no-such-page?tab=${tab}`)
        await flushPromises()
        expect(readCalls()).toEqual(calls)
      },
    )
    it.each(
      (['open', 'approval'] as const).flatMap((joinPolicy) =>
        ([null, 'pending', 'member', 'owner'] as const).flatMap((myStatus) =>
          [767, 768].map((width) => ({ joinPolicy, myStatus, width })),
        ),
      ),
    )(
      '$joinPolicy × $myStatus × $width：見られるものと入力欄',
      async ({ joinPolicy, myStatus, width }) => {
        vi.stubGlobal('innerWidth', width)
        await openTab('posts', { joinPolicy, myStatus })
        const member = myStatus === 'member' || myStatus === 'owner'
        const visible = joinPolicy === 'open' || member
        expect(body().find('#group-tab-posts').exists()).toBe(visible)
        expect(body().find('[data-test="group-composer"]').exists()).toBe(member && width >= 768)
        expect(body().find('[data-test="open-group-event"]').exists()).toBe(member && width >= 768)
        expect(body().find('[data-test="write-group-article"]').exists()).toBe(
          member && width >= 768,
        )
        expect(readCalls()).toEqual(visible ? [1, 0, 0] : [0, 0, 0])
        expect(body().text().includes(LOCKED)).toBe(!visible)
      },
    )
    it.each(['posts', 'events'] as const)('%s：空の文、通常の失敗と再読み込み', async (tab) => {
      reads[tab].mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', '失敗'))
      await openTab(tab)
      expect(body().text()).toContain('読み込みに失敗しました')
      await click(`[data-test="${reloadId(tab)}"]`)
      expect(reads[tab]).toHaveBeenCalledTimes(2)
      expect(body().text()).toContain(
        tab === 'posts' ? 'まだ投稿がありません' : 'まだイベントはありません',
      )
    })
    it.each(['posts', 'events'] as const)(
      '%s：続きを足し、グループ名のリンクを出さない',
      async (tab) => {
        const first = post({ id: 110, content: '先の行', group: fixed })
        const last = post({ id: 111, content: '続きの行', group: fixed })
        reads[tab]
          .mockResolvedValueOnce({ items: [first], nextCursor: 'next' })
          .mockResolvedValueOnce({ items: [last], nextCursor: null })
        const { wrapper } = await openTab(tab)
        expect(body().text()).toContain(first.content)
        await more(wrapper)
        expect(reads[tab]).toHaveBeenLastCalledWith(5, 'next')
        expect(body().text()).toContain(first.content)
        expect(body().text()).toContain(last.content)
        expect(body().find('[data-test="post-group"]').exists()).toBe(false)
      },
    )
    it('イベントの続きが重なっても同じ id は1行だけ', async () => {
      reads.events
        .mockResolvedValueOnce({ items: [secretEvent], nextCursor: 'next' })
        .mockResolvedValueOnce({
          items: [secretEvent, post({ id: 103, content: '後の行' })],
          nextCursor: null,
        })
      const { wrapper } = await openTab('events')
      await more(wrapper)
      expect(body().text().split(secretEvent.content)).toHaveLength(2)
      expect(body().text()).toContain('後の行')
    })
    it.each(['posts', 'events'] as const)('%s で読んだいいねの値をストアに教える', async (tab) => {
      reads[tab].mockResolvedValue({
        items: [post({ liked: true, likeCount: 8 })],
        nextCursor: null,
      })
      const { pinia } = await openTab(tab)
      expect(usePostLikeStore(pinia).isLiked(post())).toBe(true)
      expect(usePostLikeStore(pinia).likeCount(post())).toBe(8)
    })
    it.each(
      tabs.flatMap((tab) =>
        (['first', 'more'] as const).flatMap((when) =>
          (['success', 'failure'] as const).map((result) => ({ tab, when, result })),
        ),
      ),
    )('$tab $when の古い $result は別のグループに持ち込まない', async ({ tab, when, result }) => {
      const late = deferred<CursorPage<postsApi.Post> & Members>()
      seeded()
      if (when === 'first') reads[tab].mockReturnValueOnce(late.promise)
      const { router, wrapper } = await openTab(tab)
      if (when === 'more') {
        reads[tab].mockReturnValueOnce(late.promise)
        await more(wrapper)
      }
      expect(reads[tab]).toHaveBeenCalledTimes(when === 'first' ? 1 : 2)
      fetchGroup.mockResolvedValue(group({ id: 8, name: '次のグループ', myStatus: 'member' }))
      reads[tab].mockResolvedValue(empty)
      await router.push(`/groups/8?tab=${tab}`)
      await flushPromises()
      if (result === 'success')
        late.resolve({ items: items[tab], nextCursor: null } as CursorPage<postsApi.Post> & Members)
      else late.reject(membersOnly())
      await flushPromises()
      expect(body().text()).toContain('次のグループ')
      noSecrets()
      expect(body().text()).not.toContain('読み込みに失敗しました')
      expect(fetchGroup).toHaveBeenCalledTimes(2)
      expect(reads[tab]).toHaveBeenLastCalledWith(8, null)
    })
    it('別のグループへ移ると、読んだ3つの一覧を全部空にする', async () => {
      const { router } = await allTabs()
      fetchGroup.mockResolvedValue(group({ id: 8, myStatus: 'member' }))
      for (const tab of tabs) reads[tab].mockResolvedValue(empty)
      await router.push('/groups/8')
      await flushPromises()
      for (const tab of tabs) {
        await select(tab)
        noSecrets()
      }
      expect(body().get('[data-test="group-name"]').text()).toBe('SF 読書会')
    })

    describe('どの一覧でも、最初・続きの409を1回だけ確かめる', () => {
      it.each(
        (['posts', 'events'] as const).flatMap((tab) =>
          (['first', 'more'] as const).map((when) => ({ tab, when })),
        ),
      )(
        '$tab $when：409後の押し直しだけで再び1回読み、続きは前の行の後ろへ足す',
        async ({ tab, when }) => {
          seeded()
          const mounted = await openTab(when === 'first' ? 'members' : tab)
          reads[tab]
            .mockRejectedValueOnce(membersOnly())
            .mockRejectedValueOnce(membersOnly())
            .mockResolvedValue({
              items: [post({ id: 200, content: '再試行した行' })],
              nextCursor: null,
            })
          if (when === 'first') await select(tab)
          else await more(mounted.wrapper)
          const calls = reads[tab].mock.calls.length
          expect(fetchGroup).toHaveBeenCalledTimes(2)
          await click(`[data-test="${reloadId(tab)}"]`)
          expect(reads[tab]).toHaveBeenCalledTimes(calls + 1)
          expect(fetchGroup).toHaveBeenCalledTimes(3)
          await click(`[data-test="${reloadId(tab)}"]`)
          expect(reads[tab]).toHaveBeenCalledTimes(calls + 2)
          expect(reads[tab]).toHaveBeenLastCalledWith(5, when === 'first' ? null : 'next')
          expect(fetchGroup).toHaveBeenCalledTimes(3)
          expect(body().text()).toContain('再試行した行')
          expect(
            body()
              .text()
              .includes(tab === 'posts' ? secretPost.content : secretEvent.content),
          ).toBe(when === 'more')
        },
      )
      const cases = tabs.flatMap((tab) =>
        (['first', 'more'] as const).flatMap((when) =>
          (['joined', 'removed', 'failed', 'missing'] as const).map((result) => ({
            tab,
            when,
            result,
          })),
        ),
      )
      it.each(cases)('$tab $when → $result', async ({ tab, when, result }) => {
        const late = deferred<groupsApi.Group>()
        seeded()
        const mounted = await openTab(when === 'first' ? tabs.find((key) => key !== tab)! : tab)
        if (when === 'first') {
          for (const other of tabs.filter((key) => key !== tab)) await select(other)
        } else {
          for (const other of tabs) await select(other)
          await select(tab)
        }
        fetchGroup.mockReturnValueOnce(late.promise)
        reads[tab].mockRejectedValueOnce(membersOnly())
        const before = fetchGroup.mock.calls.length
        if (when === 'first') await select(tab)
        else await more(mounted.wrapper)
        expect(fetchGroup).toHaveBeenCalledTimes(before + 1)
        if (when === 'more')
          visibleText(
            tab === 'posts' ? secretPost.content : tab === 'events' ? secretEvent.content : '花子',
          )
        const groupCalls = fetchGroup.mock.calls.length
        const calls = readCalls()
        if (result === 'joined') late.resolve(joined)
        else if (result === 'removed') late.resolve(removed)
        else if (result === 'missing') late.reject(groupNotFound())
        else late.reject(new ApiError(500, 'INTERNAL_ERROR', '失敗'))
        await flushPromises()
        expect(fetchGroup).toHaveBeenCalledTimes(groupCalls)
        expect(readCalls()).toEqual(calls)
        if (result === 'removed') {
          visibleText(LOCKED)
          elementPresent('#group-tabpanel', false)
          noSecrets()
        } else if (result === 'missing') {
          visibleText(NOT_FOUND)
          noSecrets()
        } else {
          visibleText('読み込みに失敗しました')
          elementPresent(`[data-test="${reloadId(tab)}"]`, true)
          if (result === 'failed') {
            for (const key of tabs) reads[key].mockResolvedValue(empty)
            for (const other of tabs) {
              await select(other)
              noSecrets()
            }
          } else if (when === 'more')
            visibleText(
              tab === 'posts'
                ? secretPost.content
                : tab === 'events'
                  ? secretEvent.content
                  : '花子',
            )
        }
      })
      it('2つの一覧で409が重なっても、同時の読み直しは1回だけ', async () => {
        const refresh = deferred<groupsApi.Group>()
        const p = deferred<CursorPage<postsApi.Post>>()
        const e = deferred<CursorPage<postsApi.Post>>()
        reads.posts.mockReturnValue(p.promise)
        reads.events.mockReturnValue(e.promise)
        await openTab()
        fetchGroup.mockReturnValue(refresh.promise)
        await select('events')
        p.reject(membersOnly())
        e.reject(membersOnly())
        await flushPromises()
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        refresh.resolve(removed)
        await flushPromises()
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        noSecrets()
        expect(body().text()).toContain(LOCKED)
      })
      it('409の読み直し中に退会しても、あとで届く古い返事で3つの一覧を戻さない', async () => {
        const { wrapper } = await allTabs()
        const late = deferred<groupsApi.Group>()
        fetchGroup.mockReturnValueOnce(late.promise).mockResolvedValue(joined)
        reads.members.mockRejectedValueOnce(membersOnly())
        await more(wrapper)
        leaveGroup.mockResolvedValue(removed)
        await press('leave')
        late.resolve(joined)
        await flushPromises()
        expect(action().text()).toBe('参加を申請する')
        noSecrets()
        expect(body().find('#group-tabpanel').exists()).toBe(false)
      })
      it.each(['posts', 'events'] as const)(
        '%s の409再確認中に移ったら古い返事を使わない',
        async (tab) => {
          const late = deferred<groupsApi.Group>()
          seeded()
          const { router, wrapper } = await openTab(tab)
          fetchGroup
            .mockReturnValueOnce(late.promise)
            .mockResolvedValue(group({ id: 8, name: '次のグループ' }))
          reads[tab].mockRejectedValueOnce(membersOnly())
          await more(wrapper)
          expect(fetchGroup).toHaveBeenCalledTimes(2)
          await router.push('/groups/8')
          await flushPromises()
          late.resolve(removed)
          await flushPromises()
          expect(body().text()).toContain('次のグループ')
          expect(body().text()).not.toContain(LOCKED)
        },
      )
    })

    describe('参加・申請・取り下げ・退会で一覧を更新する', () => {
      it.each([
        { kind: 'join' as const, before: null, after: 'pending' as const },
        { kind: 'withdraw' as const, before: 'pending' as const, after: null },
        { kind: 'leave' as const, before: 'member' as const, after: null },
      ])(
        '$kind 後に見られなくなったら3つの以前の内容を全部消す',
        async ({ kind, before, after }) => {
          seeded()
          await openTab('posts', { joinPolicy: 'open', myStatus: before })
          for (const tab of tabs) await select(tab)
          const result = group({ joinPolicy: 'approval', myStatus: after })
          if (kind === 'join') joinGroup.mockResolvedValue(result)
          else leaveGroup.mockResolvedValue(result)
          const calls = readCalls()
          await press(kind)
          noSecrets()
          expect(body().text()).toContain(LOCKED)
          expect(body().find('#group-tabpanel').exists()).toBe(false)
          expect(readCalls()).toEqual(calls)
        },
      )
      it.each([
        { kind: 'join' as const, before: null, after: 'member' as const, policy: 'open' as const },
        {
          kind: 'request' as const,
          before: null,
          after: 'pending' as const,
          policy: 'open' as const,
        },
        {
          kind: 'withdraw' as const,
          before: 'pending' as const,
          after: null,
          policy: 'open' as const,
        },
        { kind: 'leave' as const, before: 'member' as const, after: null, policy: 'open' as const },
      ])(
        '$kind 後も見られるときは投稿・イベントを残しメンバーだけ読み直す',
        async ({ kind, before, after, policy }) => {
          seeded()
          await openTab('posts', { joinPolicy: policy, myStatus: before })
          await select('events')
          await select('members')
          const calls = readCalls()
          const latest = group({ myStatus: after, joinPolicy: policy })
          if (kind === 'join' || kind === 'request') joinGroup.mockResolvedValue(latest)
          else leaveGroup.mockResolvedValue(latest)
          await press(kind)
          await select('posts')
          expect(body().text()).toContain(secretPost.content)
          await select('events')
          expect(body().text()).toContain(secretEvent.content)
          await select('members')
          expect(readCalls()).toEqual([calls[0], calls[1], calls[2]! + 1])
        },
      )
      it('参加で初めて見られるようになったら今の投稿タブだけ読む', async () => {
        await openTab('posts', { myStatus: null })
        expect(readCalls()).toEqual([0, 0, 0])
        joinGroup.mockResolvedValue(joined)
        await press('request')
        expect(readCalls()).toEqual([1, 0, 0])
      })
      it('承認制の退会で3つの一覧も書きかけも消す', async () => {
        await allTabs()
        await body().get('textarea[name="content"]').setValue('退会したら消す文')
        leaveGroup.mockResolvedValue(removed)
        await press('leave')
        noSecrets()
        expect(body().text()).not.toContain('退会したら消す文')
        expect(body().find('[data-test="group-composer"]').exists()).toBe(false)
      })
    })

    describe('投稿の知らせ', () => {
      it.each(['normal', 'event'] as const)(
        'このグループの created %s は投稿の先頭に足し、既に開いたイベントだけ読み直す',
        async (kind) => {
          await allTabs()
          const calls = readCalls()
          const created = post({
            id: 200,
            content: '新しい本文',
            group: fixed,
            ...(kind === 'event' && { type: 'event', event: eventSummary() }),
          })
          emitPostEvent({ type: 'created', post: created })
          await flushPromises()
          await select('posts')
          expect(body().text().indexOf(created.content)).toBeLessThan(
            body().text().indexOf(secretPost.content),
          )
          expect(readCalls()).toEqual([calls[0], calls[1]! + (kind === 'event' ? 1 : 0), calls[2]])
        },
      )
      it.each([null, { ...fixed, id: 8 }])(
        '外または別グループの created は何もしない（%s）',
        async (group) => {
          await allTabs()
          const calls = readCalls()
          emitPostEvent({
            type: 'created',
            post: post({
              id: 200,
              content: '別の投稿',
              group,
              type: 'event',
              event: eventSummary(),
            }),
          })
          await flushPromises()
          for (const tab of tabs) {
            await select(tab)
            expect(body().text()).not.toContain('別の投稿')
          }
          expect(readCalls()).toEqual(calls)
        },
      )
      it('まだ開いていない投稿・イベントは created でも読まない', async () => {
        await openTab('members')
        emitPostEvent({ type: 'created', post: secretEvent })
        await flushPromises()
        expect(readCalls()).toEqual([0, 0, 1])
      })
      it.each(
        (['posts', 'events'] as const).flatMap((tab) =>
          (['loading', 'failed'] as const).map((status) => ({ tab, status })),
        ),
      )('$tab が $status の created は読み直し、前の返事を使わない', async ({ tab, status }) => {
        const late = deferred<CursorPage<postsApi.Post>>()
        const created = tab === 'posts' ? secretPost : secretEvent
        if (status === 'loading') reads[tab].mockReturnValueOnce(late.promise)
        else reads[tab].mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', '失敗'))
        await openTab(tab)
        reads[tab].mockResolvedValue({ items: [created], nextCursor: null })
        emitPostEvent({ type: 'created', post: created })
        await flushPromises()
        expect(reads[tab]).toHaveBeenCalledTimes(2)
        late.resolve({ items: [post({ content: '古い行' })], nextCursor: null })
        await flushPromises()
        expect(body().text()).toContain(created.content)
        expect(body().text()).not.toContain('古い行')
      })
      it.each(['posts', 'events'] as const)(
        '%s の updated・deleted はその場で替える・外す',
        async (tab) => {
          await allTabs()
          await select(tab)
          const target = tab === 'posts' ? secretPost : secretEvent
          const calls = readCalls()
          emitPostEvent({ type: 'updated', post: { ...target, content: '直した本文' } })
          await flushPromises()
          expect(body().text()).toContain('直した本文')
          expect(body().text()).not.toContain(target.content)
          emitPostEvent({ type: 'deleted', id: target.id })
          await flushPromises()
          expect(body().text()).not.toContain('直した本文')
          expect(readCalls()).toEqual(calls)
        },
      )
    })

    describe('入力欄を残す・作り直す', () => {
      it('イベントを開くは tools 内の本の右で、書きかけを残して group と kind を渡す', async () => {
        const { pinia } = await openTab()
        const text = body().get<HTMLTextAreaElement>('textarea[name="content"]')
        await text.setValue('残す文')
        const button = body().get('[data-test="open-group-event"]')
        expect(button.attributes('type')).toBe('button')
        expect(
          body().get('[data-test="attach-book"]').element.compareDocumentPosition(button.element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        await button.trigger('click')
        await flushPromises()
        expect(useComposerStore(pinia).target).toEqual({
          mode: 'create',
          group: fixed,
          kind: 'event',
        })
        expect(text.element.value).toBe('残す文')
        expect(postsApi.createPost).not.toHaveBeenCalled()
      })
      it.each(['removed', 'joined', 'missing', 'failed'] as const)(
        'refused 後の再確認が %s でも書きかけとエラーを残し、自動再送しない',
        async (result) => {
          const { wrapper } = await allTabs()
          await body().get('textarea[name="content"]').setValue('コピーしたい文')
          vi.mocked(postsApi.createPost).mockRejectedValue(
            new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません'),
          )
          if (result === 'removed') fetchGroup.mockResolvedValue(removed)
          else if (result === 'joined') fetchGroup.mockResolvedValue(joined)
          else
            fetchGroup.mockRejectedValue(
              result === 'missing' ? groupNotFound() : new ApiError(500, 'INTERNAL_ERROR', '失敗'),
            )
          await wrapper.getComponent(PostForm).get('form').trigger('submit')
          await flushPromises()
          expect(body().get<HTMLTextAreaElement>('textarea[name="content"]').element.value).toBe(
            'コピーしたい文',
          )
          expect(body().get('.v-alert').text()).toContain('このグループには投稿できません')
          expect(postsApi.createPost).toHaveBeenCalledTimes(1)
          expect(fetchGroup).toHaveBeenCalledTimes(2)
          if (result === 'removed') {
            noSecrets()
            elementPresent('#group-tabpanel', false)
          }
          // #114 の 8：承認制は、読み直しに失敗しても一覧を消す
          if (result === 'failed' || result === 'missing') {
            noSecrets()
            visibleText('読み込みに失敗しました')
          }
          await wrapper.getComponent(PostForm).get('form').trigger('submit')
          await flushPromises()
          expect(vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input.groupId)).toEqual(
            [5, 5],
          )
        },
      )
      it.each([false, true])(
        '一覧の409で外れたときは、書きかけ=%s のときだけ欄を残す',
        async (dirty) => {
          const { wrapper } = await allTabs()
          if (dirty) await body().get('textarea[name="content"]').setValue('残す文')
          fetchGroup.mockResolvedValue(removed)
          reads.members.mockRejectedValueOnce(membersOnly())
          await more(wrapper)
          noSecrets()
          expect(body().find('[data-test="group-composer"]').exists()).toBe(dirty)
          if (dirty) composerText('残す文')
        },
      )
      it('グループ5の送信失敗後に8へ移ると欄を作り直し、同じ文を別の送り先と番号で送る', async () => {
        const { router, wrapper } = await openTab()
        vi.mocked(postsApi.createPost).mockRejectedValueOnce(
          new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
        )
        await body().get('textarea[name="content"]').setValue('同じ文')
        await wrapper.getComponent(PostForm).get('form').trigger('submit')
        await flushPromises()
        expect(postsApi.createPost).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ groupId: 5 }),
        )
        fetchGroup.mockResolvedValue(group({ id: 8, name: '次のグループ', myStatus: 'member' }))
        await router.push('/groups/8')
        await flushPromises()
        const textarea = body().get<HTMLTextAreaElement>('textarea[name="content"]')
        expect(textarea.element.value).toBe('')
        expect(textarea.attributes('placeholder')).toBe('次のグループに投稿')
        vi.mocked(postsApi.createPost).mockResolvedValue(post())
        await textarea.setValue('同じ文')
        await wrapper.getComponent(PostForm).get('form').trigger('submit')
        await flushPromises()
        const calls = vi.mocked(postsApi.createPost).mock.calls.map(([input]) => input)
        expect(calls.map((input) => ({ content: input.content, groupId: input.groupId }))).toEqual([
          { content: '同じ文', groupId: 5 },
          { content: '同じ文', groupId: 8 },
        ])
        expect(calls[1]!.requestKey).not.toBe(calls[0]!.requestKey)
      })
    })
  })

  describe('#111：GroupPage がスマホの投稿先を渡す', () => {
    async function fabStore(pinia: Awaited<ReturnType<typeof mountScreen>>['pinia']) {
      const modulePath = '../../../shared/layout/fabGroupStore'
      const { useFabGroupStore } = await import(/* @vite-ignore */ modulePath)
      return useFabGroupStore(pinia)
    }
    it.each(
      (['open', 'approval'] as const).flatMap((joinPolicy) =>
        ([null, 'pending', 'member', 'owner'] as const).map((myStatus) => ({
          joinPolicy,
          myStatus,
        })),
      ),
    )(
      '$joinPolicy $myStatus：メンバー・管理者だけ投稿先を入れる',
      async ({ joinPolicy, myStatus }) => {
        const { pinia } = await open({ joinPolicy, myStatus })
        const store = await fabStore(pinia)
        expect(store.current).toEqual(
          myStatus === 'member' || myStatus === 'owner'
            ? { path: '/groups/5', group: { id: 5, name: 'SF 読書会', joinPolicy } }
            : null,
        )
      },
    )
    it('参加・別グループへの移動で投稿先が替わり、退会・画面を離れると消える', async () => {
      const { pinia, router } = await open()
      const store = await fabStore(pinia)
      expect(store.current).toBeNull()
      joinGroup.mockResolvedValue(group({ myStatus: 'member' }))
      await press('join')
      expect(store.current).toEqual({
        path: '/groups/5',
        group: { id: 5, name: 'SF 読書会', joinPolicy: 'open' },
      })
      fetchGroup.mockResolvedValue(group({ id: 8, name: '次の会', myStatus: 'member' }))
      await router.push('/groups/8')
      await flushPromises()
      expect(store.current).toEqual({
        path: '/groups/8',
        group: { id: 8, name: '次の会', joinPolicy: 'open' },
      })
      leaveGroup.mockResolvedValue(group({ id: 8, name: '次の会', myStatus: null }))
      await press('leave')
      expect(store.current).toBeNull()
      await router.push('/no-such-page')
      await flushPromises()
      expect(store.current).toBeNull()
    })
    it('メンバーのまま画面を離れても投稿先を消す', async () => {
      const { pinia, router } = await open({ myStatus: 'member' })
      const store = await fabStore(pinia)
      expect(store.current).not.toBeNull()
      await router.push('/no-such-page')
      await flushPromises()
      expect(store.current).toBeNull()
    })
  })

  describe('#111：退会の前後の確認', () => {
    const joined = group({ joinPolicy: 'approval', myStatus: 'member' })
    const removed = group({ joinPolicy: 'approval', myStatus: null })
    const secret = '退会前の秘密の投稿'
    const eventSecret = '退会前の秘密のイベント'
    async function ready(joinPolicy: 'open' | 'approval' = 'approval') {
      vi.stubGlobal('innerWidth', 1280)
      fetchGroup.mockResolvedValue({ ...joined, joinPolicy })
      vi.mocked(postsApi.fetchGroupPosts).mockResolvedValue({
        items: [post({ content: secret })],
        nextCursor: null,
      })
      vi.mocked(postsApi.fetchGroupEvents).mockResolvedValue({
        items: [post({ id: 2, content: eventSecret, type: 'event', event: eventSummary() })],
        nextCursor: null,
      })
      const mounted = await mountScreen('/groups/5')
      await click('#group-tab-events')
      await click('#group-tab-members')
      expect(body().text()).toContain('花子')
      return { ...mounted, snackbar: useSnackbarStore(mounted.pinia) }
    }
    const noSecrets = () => {
      for (const text of [secret, eventSecret, '花子']) expect(body().text()).not.toContain(text)
    }
    const confirmOpen = () => body().find('[data-test="confirm"]').exists()
    it.each([undefined, 0, 1, 3])(
      '確認直前の件数 %s を使い、本人確認付きで1回だけ読む',
      async (count) => {
        await ready()
        const fresh = { ...joined, name: '<b>新しい名前</b>', applicationsToCancel: count }
        fetchGroup.mockResolvedValue(fresh)
        await click('[data-test="group-action"]')
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        expect(fetchGroup).toHaveBeenLastCalledWith(5, { verifyUser: true })
        const message = `『${fresh.name}』を退会しますか？${count ? ` 申し込んでいる${count}件のイベントは取り消しになります` : ''}`
        expect(body().text()).toContain(message)
        expect(body().get('[data-test="group-name"]').text()).toBe(fresh.name)
        expect(body().find('b').exists()).toBe(false)
        expect(leaveGroup).not.toHaveBeenCalled()
      },
    )
    it('確認前の読み直し中は押せず、2回押しても読むのも確認も1つ', async () => {
      await ready()
      const late = deferred<groupsApi.Group>()
      fetchGroup.mockReturnValue(late.promise)
      await click('[data-test="group-action"]')
      expect(action().attributes('disabled')).toBeDefined()
      expect(confirmOpen()).toBe(false)
      await action().trigger('click')
      await flushPromises()
      expect(fetchGroup).toHaveBeenCalledTimes(2)
      late.resolve({ ...joined, applicationsToCancel: 2 })
      await flushPromises()
      expect(body().findAll('[data-test="confirm"]')).toHaveLength(1)
      expect(leaveGroup).not.toHaveBeenCalled()
    })
    it('確認の件数は、退会の返事が0件でも閉じる途中で替えない', async () => {
      const { wrapper } = await ready()
      fetchGroup.mockResolvedValue({ ...joined, applicationsToCancel: 3 })
      leaveGroup.mockResolvedValue({ ...removed, applicationsToCancel: 0 })
      await press('leave')
      const dialog = wrapper
        .findAllComponents(ConfirmDialog)
        .find((item) => item.props('confirmLabel') === '退会する')
      expect(dialog!.props('message')).toContain('申し込んでいる3件のイベントは取り消しになります')
      expect(leaveGroup).toHaveBeenCalledTimes(1)
    })
    it('確認前にすでに退会していたら確認を出さず、3つとも消してボタンへフォーカスを戻す', async () => {
      await ready()
      fetchGroup.mockResolvedValue(removed)
      await click('[data-test="group-action"]')
      expect(confirmOpen()).toBe(false)
      expect(leaveGroup).not.toHaveBeenCalled()
      noSecrets()
      expect(action().text()).toBe('参加を申請する')
      expect(document.activeElement).toBe(action().element)
    })
    it.each([
      new ApiError(404, 'GROUP_NOT_FOUND', NOT_FOUND),
      new ApiError(500, 'INTERNAL_ERROR', '内部の失敗'),
      new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE),
      new ApiError(409, 'USER_CHANGED', '人が替わった'),
    ])('確認前の $code は確認も退会も送らない', async (failure) => {
      await ready()
      fetchGroup.mockRejectedValue(failure)
      await click('[data-test="group-action"]')
      expect(confirmOpen()).toBe(false)
      expect(leaveGroup).not.toHaveBeenCalled()
      expect(fetchGroup).toHaveBeenCalledTimes(2)
      if (failure.code === 'GROUP_NOT_FOUND') {
        visibleText(NOT_FOUND)
        noSecrets()
      } else {
        visibleText('読み込みに失敗しました')
        focusOnAction()
      }
    })
    it.each(
      ['/groups/8', '/no-such-page'].flatMap((path) =>
        (['success', 'failure'] as const).map((result) => ({ path, result })),
      ),
    )('確認前の読み直し中に $path へ移ったら $result を使わない', async ({ path, result }) => {
      const { router, snackbar } = await ready()
      const late = deferred<groupsApi.Group>()
      fetchGroup
        .mockReturnValueOnce(late.promise)
        .mockResolvedValue(group({ id: 8, name: '次のグループ' }))
      await click('[data-test="group-action"]')
      await router.push(path)
      await flushPromises()
      if (result === 'success') late.resolve({ ...joined, applicationsToCancel: 3 })
      else late.reject(new ApiError(500, 'INTERNAL_ERROR', '古い失敗'))
      await flushPromises()
      expect(confirmOpen()).toBe(false)
      expect(leaveGroup).not.toHaveBeenCalled()
      expect(snackbar.message).toBe('')
      expect(body().text()).not.toContain('申し込んでいる3件')
      if (path === '/groups/8') visibleText('次のグループ')
    })

    const failures = [
      { status: 500, code: 'INTERNAL_ERROR', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      { status: 503, code: 'UNKNOWN', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      {
        status: null,
        code: 'NETWORK_ERROR',
        message: NETWORK_ERROR_MESSAGE,
        shown: NETWORK_ERROR_MESSAGE,
      },
    ]
    const outcomes = ['removed', 'joined', 'missing', 'failed', 'userChanged'] as const
    function successfulLeave(
      policy: 'open' | 'approval',
      snackbar: ReturnType<typeof useSnackbarStore>,
    ) {
      expect(snackbar.message).toBe('グループを退会しました')
      expect(body().find('[data-test="group-composer"]').exists()).toBe(false)
      expect(action().text()).toBe(policy === 'approval' ? '参加を申請する' : '参加する')
    }
    function failedLeave(shown: string, snackbar: ReturnType<typeof useSnackbarStore>) {
      expect(snackbar.message).toBe(shown)
      expect(action().text()).toBe('退会する')
      expect(action().attributes('disabled')).toBeUndefined()
      composerText('書きかけの文')
    }
    async function manuallyRetryLeave(
      shown: string,
      snackbar: ReturnType<typeof useSnackbarStore>,
    ) {
      await press('leave')
      expect(leaveGroup).toHaveBeenCalledTimes(2)
      expect(fetchGroup).toHaveBeenCalledTimes(5)
      expect(fetchGroup.mock.calls.slice(3)).toEqual([
        [5, { verifyUser: true }],
        [5, { verifyUser: true }],
      ])
      expect(fetchMembers).toHaveBeenCalledTimes(1)
      expect(snackbar.message).toBe(shown)
      expect(action().attributes('disabled')).toBeUndefined()
    }
    it.each(
      failures.flatMap((failure) =>
        (['open', 'approval'] as const).flatMap((policy) =>
          outcomes.map((result) => ({ ...failure, policy, result })),
        ),
      ),
    )(
      '退会 $status → $policy $result：要求を再送せず1回だけ本人確認付きで読み直す',
      async ({ status, code, message, shown, policy, result }) => {
        const { snackbar, wrapper } = await ready(policy)
        await body().get('textarea[name="content"]').setValue('書きかけの文')
        leaveGroup.mockRejectedValue(new ApiError(status, code, message))
        const refresh = deferred<groupsApi.Group>()
        fetchGroup
          .mockResolvedValueOnce({ ...joined, joinPolicy: policy })
          .mockReturnValueOnce(refresh.promise)
        await press('leave')
        expect(leaveGroup).toHaveBeenCalledExactlyOnceWith(5)
        expect(fetchGroup).toHaveBeenCalledTimes(3)
        expect(fetchGroup.mock.calls.slice(1)).toEqual([
          [5, { verifyUser: true }],
          [5, { verifyUser: true }],
        ])
        expect(action().attributes('disabled')).toBeDefined()
        await action().trigger('click')
        await flushPromises()
        expect(fetchGroup).toHaveBeenCalledTimes(3)
        if (result === 'removed') refresh.resolve({ ...removed, joinPolicy: policy })
        else if (result === 'joined') refresh.resolve({ ...joined, joinPolicy: policy })
        else if (result === 'missing') refresh.reject(groupNotFound())
        else
          refresh.reject(
            new ApiError(
              result === 'userChanged' ? 409 : 500,
              result === 'userChanged' ? 'USER_CHANGED' : 'INTERNAL_ERROR',
              '再確認の失敗',
            ),
          )
        await flushPromises()
        expect(leaveGroup).toHaveBeenCalledTimes(1)
        expect(fetchGroup).toHaveBeenCalledTimes(3)
        const confirmation = wrapper
          .findAllComponents(ConfirmDialog)
          .find((dialog) => dialog.props('confirmLabel') === '退会する')
        expect(confirmation?.props('modelValue') ?? false).toBe(false)
        expect(postsApi.fetchGroupPosts).toHaveBeenCalledTimes(1)
        expect(postsApi.fetchGroupEvents).toHaveBeenCalledTimes(1)
        expect(fetchMembers).toHaveBeenCalledTimes(
          policy === 'open' && result === 'removed' ? 2 : 1,
        )
        if (result === 'removed') {
          successfulLeave(policy, snackbar)
        } else if (result === 'missing') {
          visibleText(NOT_FOUND)
          noSecrets()
        } else {
          failedLeave(shown, snackbar)
        }
        const cleared =
          policy === 'approval' &&
          (result === 'removed' || result === 'failed' || result === 'userChanged')
        if (cleared) {
          noSecrets()
          if (result !== 'removed') {
            visibleText('読み込みに失敗しました')
            vi.mocked(postsApi.fetchGroupPosts).mockResolvedValue({ items: [], nextCursor: null })
            vi.mocked(postsApi.fetchGroupEvents).mockResolvedValue({ items: [], nextCursor: null })
            fetchMembers.mockResolvedValue(page([]))
            for (const tab of ['posts', 'events', 'members']) {
              await click(`#group-tab-${tab}`)
              noSecrets()
            }
          }
        } else if (result !== 'missing') {
          await click('#group-tab-posts')
          visibleText(secret)
          await click('#group-tab-events')
          visibleText(eventSecret)
          await click('#group-tab-members')
          // open の退会成功だけはメンバーを読み直す
          if (result !== 'removed') visibleText('花子')
        }
        if (result === 'joined') await manuallyRetryLeave(shown, snackbar)
      },
    )
    it('退会失敗の再確認中に別グループへ移ったら、古い成功扱いも一覧も出さない', async () => {
      const { router, snackbar } = await ready()
      const late = deferred<groupsApi.Group>()
      leaveGroup.mockRejectedValue(new ApiError(503, 'INTERNAL_ERROR', '失敗'))
      fetchGroup
        .mockResolvedValueOnce(joined)
        .mockReturnValueOnce(late.promise)
        .mockResolvedValue(group({ id: 8, name: '次のグループ' }))
      await press('leave')
      await router.push('/groups/8')
      await flushPromises()
      late.resolve(removed)
      await flushPromises()
      expect(body().text()).toContain('次のグループ')
      expect(snackbar.message).not.toBe('グループを退会しました')
      expect(leaveGroup).toHaveBeenCalledTimes(1)
    })
  })

  describe('出すもの', () => {
    it('名前・参加方法・説明・メンバー数・管理者を出し、見出しに名前を入れる', async () => {
      const { pinia } = await open({ description: '1行目\n2行目' })

      expect(fetchGroup).toHaveBeenCalledWith(5)
      expect(body().get('h2[data-test="group-name"]').text()).toBe('SF 読書会')
      expect(body().get('[data-test="group-policy"]').text()).toBe('誰でも入れる')
      expect(body().get('[data-test="group-description"]').element.textContent).toContain(
        '1行目\n2行目',
      )
      expect(body().get('[data-test="group-count"]').text()).toBe('メンバー 24人')
      const link = body().get('[data-test="group-owner"]')
      expect(link.attributes('href')).toBe('/users/suzu')
      expect(link.text()).toContain('鈴木')
      expect(usePageTitleStore(pinia).current).toEqual({ path: '/groups/5', title: 'SF 読書会' })
    })

    it('承認制は「承認制」。説明がなければ出さない', async () => {
      await open({ joinPolicy: 'approval', description: null })

      expect(body().get('[data-test="group-policy"]').text()).toBe('承認制')
      expect(body().find('[data-test="group-description"]').exists()).toBe(false)
    })

    it('読み込み中はスケルトン', async () => {
      fetchGroup.mockReturnValue(new Promise(() => {}))

      const { wrapper } = await mountScreen('/groups/5?tab=members')

      expect(wrapper.find('.v-skeleton-loader').exists()).toBe(true)
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it.each([
      ['open', null, '参加する'],
      ['open', 'pending', '申請を取り下げる'],
      ['open', 'member', '退会する'],
      ['open', 'owner', '設定'],
      ['approval', null, '参加を申請する'],
      ['approval', 'pending', '申請を取り下げる'],
      ['approval', 'member', '退会する'],
      ['approval', 'owner', '設定'],
    ] as const)('%s × %s のボタンは %s', async (joinPolicy, myStatus, label) => {
      await open({ joinPolicy, myStatus })

      const buttons = body().findAll('[data-test="group-action"]')
      expect(buttons.map((button) => button.text())).toEqual([label])
    })

    it('「設定」はグループの設定へのリンク', async () => {
      await open({ joinPolicy: 'approval', myStatus: 'owner' })

      expect(action().attributes('href')).toBe('/groups/5/settings')
    })
  })

  describe('メンバー', () => {
    it.each([
      ['open', null],
      ['open', 'pending'],
      ['open', 'member'],
      ['open', 'owner'],
      ['approval', 'member'],
      ['approval', 'owner'],
    ] as const)('%s × %s はメンバーを読んで出す', async (joinPolicy, myStatus) => {
      await open({ joinPolicy, myStatus })

      expect(fetchMembers).toHaveBeenCalledWith(5, null)
      expect(rows()).toHaveLength(2)
      expect(body().find('[data-test="members-locked"]').exists()).toBe(false)
    })

    it.each([null, 'pending'] as const)(
      '承認制で %s なら、API を呼ばずに「メンバーだけが見られます」',
      async (myStatus) => {
        await open({ joinPolicy: 'approval', myStatus })

        expect(body().get('[data-test="members-locked"]').text()).toBe(LOCKED)
        expect(fetchMembers).not.toHaveBeenCalled()
        expect(rows()).toHaveLength(0)
      },
    )

    it('管理者だけに「管理者」の印を、UserListItem の外に付ける', async () => {
      const { wrapper } = await open()

      expect(rows()[0]!.get('[data-test="member-owner"]').text()).toBe('管理者')
      expect(rows()[1]!.find('[data-test="member-owner"]').exists()).toBe(false)
      const item = wrapper.findAllComponents(UserListItem)[0]!.element
      const mark = body().get('[data-test="member-owner"]').element
      expect(item.contains(mark)).toBe(false)
      expect(mark.closest('li')!.contains(item)).toBe(true)
    })

    it('管理者の行にも、フォローのボタンを出す', async () => {
      await open()

      expect(rows()[0]!.get('[data-test="follow-label"]').text()).toBe('フォローする')
      expect(rows()[1]!.get('[data-test="follow-label"]').text()).toBe('フォローする')
    })

    it('読んだ人の状態を、フォローのストアに教える', async () => {
      fetchMembers.mockResolvedValue(page([member({ user: user({ following: true }) })]))

      const { pinia } = await open()

      expect(useFollowStore(pinia).isFollowing(user({ following: false }))).toBe(true)
    })

    it('読み始めたあとに押したフォローは、届いた古い値で戻さない', async () => {
      const members = deferred<Members>()
      fetchMembers.mockReturnValue(members.promise)
      const { pinia } = await open()
      const follows = useFollowStore(pinia)

      follows.set(user(), true)
      await flushPromises()
      members.resolve(page([hanako]))
      await flushPromises()

      expect(follows.isFollowing(user())).toBe(true)
    })

    it('下まで来たら続きを読んで足す', async () => {
      fetchMembers
        .mockResolvedValueOnce(page([owner], 'next'))
        .mockResolvedValueOnce(page([hanako]))
      const { wrapper } = await open()

      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()

      expect(fetchMembers).toHaveBeenLastCalledWith(5, 'next')
      expect(rows()).toHaveLength(2)
    })
  })

  describe('読み込みの失敗', () => {
    it('ないグループは「このグループは見つかりません」', async () => {
      fetchGroup.mockRejectedValue(groupNotFound())

      await mountScreen('/groups/5?tab=members')

      expect(body().text()).toContain(NOT_FOUND)
      expect(action().exists()).toBe(false)
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it('グループの失敗は「読み込みに失敗しました」で、もう一度読める', async () => {
      fetchGroup
        .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
        .mockResolvedValue(group())
      await mountScreen('/groups/5?tab=members')
      expect(body().text()).toContain('読み込みに失敗しました')

      await click('[data-test="reload"]')

      expect(fetchGroup).toHaveBeenCalledTimes(2)
      expect(body().get('[data-test="group-name"]').text()).toBe('SF 読書会')
      expect(rows()).toHaveLength(2)
    })

    it('メンバーの失敗は、グループを残して、もう一度読める', async () => {
      fetchMembers.mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE))
      await open()
      expect(body().text()).toContain('読み込みに失敗しました')
      expect(body().find('[data-test="group-name"]').exists()).toBe(true)

      await click('[data-test="reload-members"]')

      expect(fetchMembers).toHaveBeenCalledTimes(2)
      expect(rows()).toHaveLength(2)
    })
  })

  describe('押したとき（成功）', () => {
    it('「参加する」は確認なしですぐ送り、返事の Group に置き換えてメンバーを読み直す', async () => {
      joinGroup.mockResolvedValue(group({ myStatus: 'member', memberCount: 25 }))
      const { snackbar } = await open()

      await press('join')

      expect(joinGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('参加しました')
      expect(action().text()).toBe('退会する')
      expect(body().get('[data-test="group-count"]').text()).toBe('メンバー 25人')
      expect(fetchMembers).toHaveBeenCalledTimes(2)
    })

    it('「参加を申請する」は確認なしで送り、「参加を申請しました」。メンバーは読まない', async () => {
      joinGroup.mockResolvedValue(group({ joinPolicy: 'approval', myStatus: 'pending' }))
      const { snackbar } = await open({ joinPolicy: 'approval' })

      await press('request')

      expect(joinGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('参加を申請しました')
      expect(action().text()).toBe('申請を取り下げる')
      expect(body().get('[data-test="members-locked"]').text()).toBe(LOCKED)
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it('申請したら返事が member だったときは「参加しました」で、メンバーを読む', async () => {
      joinGroup.mockResolvedValue(group({ myStatus: 'member' }))
      const { snackbar } = await open({ joinPolicy: 'approval' })

      await press('request')

      expect(snackbar.message).toBe('参加しました')
      expect(action().text()).toBe('退会する')
      expect(fetchMembers).toHaveBeenCalledWith(5, null)
      expect(rows()).toHaveLength(2)
    })

    it('参加を押したら返事が pending だったときは「参加を申請しました」で、名前を消す', async () => {
      joinGroup.mockResolvedValue(group({ joinPolicy: 'approval', myStatus: 'pending' }))
      const { snackbar } = await open()
      expect(rows()).toHaveLength(2)

      await press('join')

      expect(snackbar.message).toBe('参加を申請しました')
      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
      expect(body().find('[data-test="members-locked"]').exists()).toBe(true)
    })

    it('返事が owner なら、画面の下の文言は出さない', async () => {
      joinGroup.mockResolvedValue(group({ myStatus: 'owner' }))
      const { snackbar } = await open()

      await press('join')

      expect(snackbar.message).toBe('')
      expect(snackbar.visible).toBe(false)
      expect(action().text()).toBe('設定')
    })

    it('「申請を取り下げる」は確認なしで送る', async () => {
      leaveGroup.mockResolvedValue(group({ joinPolicy: 'approval' }))
      const { snackbar } = await open({ joinPolicy: 'approval', myStatus: 'pending' })

      await press('withdraw')

      expect(leaveGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('申請を取り下げました')
      expect(action().text()).toBe('参加を申請する')
      expect(fetchMembers).not.toHaveBeenCalled()
    })

    it('「退会する」は確かめる（赤の「退会する」）。確かめるまで送らない', async () => {
      const { leaveConfirm } = await open({ myStatus: 'member' })

      await click('[data-test="group-action"]')

      expect(body().text()).toContain('『SF 読書会』を退会しますか？')
      expect(leaveConfirm()!.props('confirmLabel')).toBe('退会する')
      expect(leaveConfirm()!.props('danger')).toBe(true)
      expect(leaveGroup).not.toHaveBeenCalled()
    })

    it('確認で「キャンセル」なら送らない', async () => {
      const { leaveConfirm, snackbar } = await open({ myStatus: 'member' })

      await click('[data-test="group-action"]')
      await click('[data-test="cancel"]')

      expect(leaveGroup).not.toHaveBeenCalled()
      expect(leaveConfirm()!.props('modelValue')).toBe(false)
      expect(action().text()).toBe('退会する')
      expect(snackbar.message).toBe('')
    })

    it('誰でも入れるグループを退会すると、メンバーを読み直す', async () => {
      leaveGroup.mockResolvedValue(group({ memberCount: 23 }))
      const { snackbar, leaveConfirm } = await open({ myStatus: 'member' })
      fetchMembers.mockResolvedValue(page([owner]))

      await press('leave')

      expect(leaveGroup).toHaveBeenCalledWith(5)
      expect(snackbar.message).toBe('グループを退会しました')
      expect(action().text()).toBe('参加する')
      expect(body().get('[data-test="group-count"]').text()).toBe('メンバー 23人')
      expect(fetchMembers).toHaveBeenCalledTimes(2)
      expect(rows()).toHaveLength(1)
      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
    })

    it('承認制を退会すると、メンバーの名前が消える（読み直さない）', async () => {
      leaveGroup.mockResolvedValue(group({ joinPolicy: 'approval' }))
      const { snackbar } = await open({ joinPolicy: 'approval', myStatus: 'member' })
      expect(names()).toContain('花子')

      await press('leave')

      expect(snackbar.message).toBe('グループを退会しました')
      expect(action().text()).toBe('参加を申請する')
      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
      expect(body().find('[data-test="members-locked"]').exists()).toBe(true)
      expect(fetchMembers).toHaveBeenCalledTimes(1)
    })

    it('参加を続けて押しても、1回だけ送る', async () => {
      joinGroup.mockReturnValue(new Promise(() => {}))
      await open()

      await click('[data-test="group-action"]')
      await click('[data-test="group-action"]')

      expect(joinGroup).toHaveBeenCalledTimes(1)
    })

    it('退会の確認を続けて押しても1回だけ送り、送っているあいだは loading', async () => {
      const reply = deferred<groupsApi.Group>()
      leaveGroup.mockReturnValue(reply.promise)
      const { leaveConfirm } = await open({ myStatus: 'member' })

      await click('[data-test="group-action"]')
      await click('[data-test="confirm"]')
      await click('[data-test="confirm"]')

      expect(leaveGroup).toHaveBeenCalledTimes(1)
      expect(leaveConfirm()!.props('loading')).toBe(true)
      expect(leaveConfirm()!.props('modelValue')).toBe(true)

      reply.resolve(group())
      await flushPromises()

      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
    })
  })

  describe('押したとき（失敗）', () => {
    const kinds = [
      { kind: 'join', values: {}, label: '参加する' },
      { kind: 'request', values: { joinPolicy: 'approval' }, label: '参加を申請する' },
      {
        kind: 'withdraw',
        values: { joinPolicy: 'approval', myStatus: 'pending' },
        label: '申請を取り下げる',
      },
      { kind: 'leave', values: { myStatus: 'member' }, label: '退会する' },
    ] as const
    const send = (kind: (typeof kinds)[number]['kind']) =>
      kind === 'join' || kind === 'request' ? joinGroup : leaveGroup

    const failures = [
      {
        status: 409,
        code: 'USER_CHANGED',
        message: '別のアカウントです',
        shown: '別のアカウントです',
      },
      { status: 500, code: 'INTERNAL_ERROR', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      { status: 503, code: 'UNKNOWN', message: '中の失敗', shown: SAVE_FAILED_MESSAGE },
      {
        status: null,
        code: 'NETWORK_ERROR',
        message: NETWORK_ERROR_MESSAGE,
        shown: NETWORK_ERROR_MESSAGE,
      },
      {
        status: 422,
        code: 'OWNER_CANNOT_LEAVE',
        message: '管理者は退会できません',
        shown: '管理者は退会できません',
      },
    ]

    it.each(
      kinds.flatMap((item) =>
        failures
          .filter(
            (failure) => item.kind !== 'leave' || (failure.status !== null && failure.status < 500),
          )
          .map((failure) => ({ ...item, ...failure })),
      ),
    )(
      '$kind の $status $code は「$shown」で、今の表示のまま',
      async ({ kind, values, label, status, code, message, shown }) => {
        send(kind).mockRejectedValue(new ApiError(status, code, message))
        const { snackbar, leaveConfirm } = await open(values)
        const memberCalls = fetchMembers.mock.calls.length

        await press(kind)

        expect(snackbar.message).toBe(shown)
        expect(action().text()).toBe(label)
        expect(action().attributes('disabled')).toBeUndefined()
        expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
        // 読み直しは、新しい人の Cookie で送られることがあるので、しない
        expect(fetchGroup).toHaveBeenCalledTimes(kind === 'leave' ? 2 : 1)
        expect(fetchMembers).toHaveBeenCalledTimes(memberCalls)

        await press(kind)
        expect(send(kind)).toHaveBeenCalledTimes(2)
      },
    )

    it.each(kinds)(
      '$kind の 404 は、文言を出さずに「このグループは見つかりません」',
      async ({ kind, values }) => {
        send(kind).mockRejectedValue(groupNotFound())
        const { snackbar } = await open(values)

        await press(kind)

        expect(body().text()).toContain(NOT_FOUND)
        expect(snackbar.message).toBe('')
        expect(action().exists()).toBe(false)
        expect(rows()).toHaveLength(0)
        expect(body().text()).not.toContain('花子')
      },
    )
  })

  describe('返事を待つ間に移ったとき', () => {
    const other = group({ id: 8, name: '別のグループ' })
    const byId = () =>
      fetchGroup.mockImplementation(async (id: number) => (id === 8 ? other : group()))

    it.each(['success', 'failure'] as const)(
      '別のグループへ移ったら、返事（%s）は使わず、文言も出さない',
      async (result) => {
        const reply = deferred<groupsApi.Group>()
        joinGroup.mockReturnValueOnce(reply.promise)
        const { router, snackbar } = await open()
        byId()
        await click('[data-test="group-action"]')

        await router.push('/groups/8?tab=members')
        await flushPromises()
        if (result === 'success') reply.resolve(group({ myStatus: 'member' }))
        else reply.reject(new ApiError(500, 'INTERNAL_ERROR', '中の失敗'))
        await flushPromises()

        expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
        expect(action().text()).toBe('参加する')
        expect(snackbar.message).toBe('')
      },
    )

    it('前のグループの送っている印は片づけるので、移った先でも押せる', async () => {
      joinGroup.mockReturnValue(new Promise(() => {}))
      const { router } = await open()
      byId()
      await click('[data-test="group-action"]')

      await router.push('/groups/8?tab=members')
      await flushPromises()
      expect(action().attributes('disabled')).toBeUndefined()
      await click('[data-test="group-action"]')

      expect(joinGroup).toHaveBeenLastCalledWith(8)
      expect(joinGroup).toHaveBeenCalledTimes(2)
    })

    it('別の画面へ移ったら、返事は使わず、文言も出さない', async () => {
      const reply = deferred<groupsApi.Group>()
      joinGroup.mockReturnValue(reply.promise)
      const { router, snackbar } = await open()
      await click('[data-test="group-action"]')

      await router.push('/no-such-page')
      await flushPromises()
      reply.resolve(group({ myStatus: 'member' }))
      await flushPromises()

      expect(snackbar.message).toBe('')
    })

    it('別のグループへ移ったら、開いている確認は閉じる', async () => {
      const { router, leaveConfirm } = await open({ myStatus: 'member' })
      byId()
      fetchGroup.mockImplementation(async (id) =>
        id === 5 ? group({ myStatus: 'member' }) : other,
      )
      await click('[data-test="group-action"]')
      expect(leaveConfirm()!.props('modelValue')).toBe(true)

      await router.push('/groups/8?tab=members')
      await flushPromises()

      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
      expect(leaveGroup).not.toHaveBeenCalled()
    })
  })

  describe('URL の id が変わったら', () => {
    const other = group({ id: 8, name: '別のグループ' })
    const jiro = member({ user: user({ id: 4, username: 'jiro', displayName: '次郎' }) })

    it('読み直して、前のグループの中身は残さない', async () => {
      const { router, pinia } = await open()
      fetchGroup.mockResolvedValue(other)
      fetchMembers.mockResolvedValue(page([jiro]))

      await router.push('/groups/8?tab=members')
      await flushPromises()

      expect(fetchGroup).toHaveBeenLastCalledWith(8)
      expect(fetchMembers).toHaveBeenLastCalledWith(8, null)
      expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
      expect(names()).toContain('次郎')
      expect(names()).not.toContain('花子')
      expect(usePageTitleStore(pinia).current).toEqual({
        path: '/groups/8',
        title: '別のグループ',
      })
    })

    it('前のグループの返事があとから届いても、使わない', async () => {
      const late = deferred<groupsApi.Group>()
      fetchGroup.mockReturnValueOnce(late.promise).mockResolvedValue(other)
      const { router } = await mountScreen('/groups/5?tab=members')

      await router.push('/groups/8?tab=members')
      await flushPromises()
      late.resolve(group())
      await flushPromises()

      expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
    })

    it('前のグループのメンバーの返事があとから届いても、使わない', async () => {
      const late = deferred<Members>()
      fetchMembers.mockReturnValueOnce(late.promise).mockResolvedValue(page([jiro]))
      const { router } = await open()
      fetchGroup.mockResolvedValue(other)

      await router.push('/groups/8?tab=members')
      await flushPromises()
      late.resolve(page([hanako]))
      await flushPromises()

      expect(names()).toContain('次郎')
      expect(names()).not.toContain('花子')
    })
  })

  describe('メンバーの 409 GROUP_MEMBERS_ONLY', () => {
    const joined = group({ joinPolicy: 'approval', myStatus: 'member' })
    const removed = group({ joinPolicy: 'approval', myStatus: null })

    // 最初の読み込みで断られる場合と、続きで断られる場合
    async function refused(when: 'first' | 'more') {
      if (when === 'first') {
        fetchMembers.mockRejectedValue(membersOnly())
        await mountScreen('/groups/5?tab=members')
        return
      }
      fetchMembers
        .mockResolvedValueOnce(page([owner, hanako], 'next'))
        .mockRejectedValue(membersOnly())
      const { wrapper } = await mountScreen('/groups/5?tab=members')
      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
    }
    const calls = { first: 1, more: 2 }

    it.each(['first', 'more'] as const)(
      '%s：グループを1回だけ読み直し、見られなければ名前を消す',
      async (when) => {
        fetchGroup.mockResolvedValueOnce(joined).mockResolvedValue(removed)

        await refused(when)

        expect(fetchGroup).toHaveBeenCalledTimes(2)
        expect(fetchMembers).toHaveBeenCalledTimes(calls[when])
        expect(body().get('[data-test="members-locked"]').text()).toBe(LOCKED)
        expect(action().text()).toBe('参加を申請する')
        expect(rows()).toHaveLength(0)
        expect(body().text()).not.toContain('花子')
        expect(body().find('[data-test="group-name"]').exists()).toBe(true)
      },
    )

    it.each(['first', 'more'] as const)(
      '%s：まだ見られるはずなら、メンバーの読み込みの失敗にする（自動では読み直さない）',
      async (when) => {
        fetchGroup.mockResolvedValue(joined)

        await refused(when)

        expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        expect(fetchMembers).toHaveBeenCalledTimes(calls[when])
        expect(body().find('[data-test="group-name"]').exists()).toBe(true)
      },
    )

    it.each(['first', 'more'] as const)(
      '%s：読み直しが 404 なら「このグループは見つかりません」',
      async (when) => {
        fetchGroup.mockResolvedValueOnce(joined).mockRejectedValue(groupNotFound())

        await refused(when)

        expect(body().text()).toContain(NOT_FOUND)
        expect(rows()).toHaveLength(0)
        expect(body().text()).not.toContain('花子')
        expect(fetchGroup).toHaveBeenCalledTimes(2)
      },
    )

    it.each(['first', 'more'] as const)(
      '%s：読み直しがほかの失敗なら、メンバーの読み込みの失敗にする',
      async (when) => {
        fetchGroup
          .mockResolvedValueOnce(joined)
          .mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))

        await refused(when)

        expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
        expect(body().find('[data-test="group-name"]').exists()).toBe(true)
        expect(body().text()).not.toContain(NOT_FOUND)
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        expect(fetchMembers).toHaveBeenCalledTimes(calls[when])
      },
    )
  })

  describe('メンバーの 409 のあと（続きと、押し直し）', () => {
    const joined = group({ joinPolicy: 'approval', myStatus: 'member' })
    const removed = group({ joinPolicy: 'approval', myStatus: null })
    const jiro = member({ user: user({ id: 4, username: 'jiro', displayName: '次郎' }) })
    const firstPage = page([owner, hanako], 'next')

    // 最初の読み込み、または続きで断られた所まで進める
    async function refused(when: 'first' | 'more') {
      if (when === 'first') fetchMembers.mockRejectedValue(membersOnly())
      else fetchMembers.mockResolvedValueOnce(firstPage).mockRejectedValue(membersOnly())
      const mounted = await mountScreen('/groups/5?tab=members')
      if (when === 'more') await loadNext(mounted.wrapper)
      return mounted
    }
    async function loadNext(wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) {
      wrapper.findComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
    }

    it('続きで断られても、まだ見られると確かめられたら、前の行を残す（自動では続きを読まない）', async () => {
      fetchGroup.mockResolvedValue(joined)

      const { wrapper } = await refused('more')

      expect(rows()).toHaveLength(2)
      expect(names()).toContain('花子')
      expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
      expect(wrapper.findComponent(InfiniteScroll).exists()).toBe(false)
    })

    it.each([
      { status: 500, code: 'INTERNAL_ERROR' },
      { status: null, code: 'NETWORK_ERROR' },
    ])('続きで断られ、読み直しも $code なら、前の行を消す', async ({ status, code }) => {
      fetchGroup
        .mockResolvedValueOnce(joined)
        .mockRejectedValue(new ApiError(status, code, NETWORK_ERROR_MESSAGE))

      await refused('more')

      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
      expect(body().find('[data-test="reload-members"]').exists()).toBe(true)
    })

    it.each([
      ['first', null],
      ['more', 'next'],
    ] as const)(
      '%s：「もう一度読み込む」でまた断られたら、グループの読み直しは、押した1回につき1回だけ',
      async (when, cursor) => {
        fetchGroup.mockResolvedValue(joined)
        await refused(when)
        const groupCalls = fetchGroup.mock.calls.length
        const memberCalls = fetchMembers.mock.calls.length

        for (const times of [1, 2]) {
          await click('[data-test="reload-members"]')

          expect(fetchGroup).toHaveBeenCalledTimes(groupCalls + times)
          expect(fetchMembers).toHaveBeenCalledTimes(memberCalls + times)
          expect(fetchMembers).toHaveBeenLastCalledWith(5, cursor)
          expect(rows()).toHaveLength(when === 'more' ? 2 : 0)
        }
      },
    )

    it('続きの「もう一度読み込む」が成功したら、前の行の後ろに足す', async () => {
      fetchGroup.mockResolvedValue(joined)
      fetchMembers
        .mockResolvedValueOnce(firstPage)
        .mockRejectedValueOnce(membersOnly())
        .mockResolvedValueOnce(page([jiro]))
      const { wrapper } = await mountScreen('/groups/5?tab=members')
      await loadNext(wrapper)

      await click('[data-test="reload-members"]')

      expect(rows()).toHaveLength(3)
      expect(rows()[2]!.text()).toContain('次郎')
      expect(body().find('[data-test="reload-members"]').exists()).toBe(false)
    })

    it('読み直しを待つ間に退会したら、古い読み直しの返事で戻さない', async () => {
      const late = deferred<groupsApi.Group>()
      fetchGroup
        .mockResolvedValueOnce(joined)
        .mockReturnValueOnce(late.promise)
        .mockResolvedValue(joined)
      leaveGroup.mockResolvedValue(removed)
      await refused('more')
      expect(fetchGroup).toHaveBeenCalledTimes(2)

      await press('leave')
      late.resolve(joined)
      await flushPromises()

      expect(action().text()).toBe('参加を申請する')
      expect(body().find('[data-test="members-locked"]').exists()).toBe(true)
      expect(rows()).toHaveLength(0)
      expect(body().text()).not.toContain('花子')
    })
  })

  describe('退会を待つ間に別のグループへ移ったとき', () => {
    const other = group({ id: 8, name: '別のグループ', myStatus: 'member' })
    const jiro = member({ user: user({ id: 4, username: 'jiro', displayName: '次郎' }) })

    // グループ 5 で退会を送ったまま、参加しているグループ 8 へ移る
    async function leaveThenMove() {
      const reply = deferred<groupsApi.Group>()
      leaveGroup.mockReturnValueOnce(reply.promise).mockReturnValue(new Promise(() => {}))
      const mounted = await open({ myStatus: 'member' })
      await press('leave')
      fetchGroup.mockResolvedValue(other)
      fetchMembers.mockResolvedValue(page([jiro]))
      await mounted.router.push('/groups/8?tab=members')
      await flushPromises()
      return { ...mounted, reply }
    }

    it.each([
      ['成功', null],
      ['500', new ApiError(500, 'INTERNAL_ERROR', '中の失敗')],
      ['GROUP_NOT_FOUND', groupNotFound()],
    ] as const)('確認は閉じ、前の返事（%s）は使わず、文言も出さない', async (_, failure) => {
      const { reply, snackbar, leaveConfirm } = await leaveThenMove()
      expect(leaveConfirm()?.props('modelValue') ?? false).toBe(false)
      expect(action().attributes('disabled')).toBeUndefined()

      if (failure) reply.reject(failure)
      else reply.resolve(group())
      await flushPromises()

      expect(body().get('[data-test="group-name"]').text()).toBe('別のグループ')
      expect(action().text()).toBe('退会する')
      expect(names()).toContain('次郎')
      expect(body().text()).not.toContain(NOT_FOUND)
      expect(snackbar.message).toBe('')
    })

    it('移った先で開いている退会の確認は、前の返事で閉じない', async () => {
      const { reply, leaveConfirm } = await leaveThenMove()
      await click('[data-test="group-action"]')
      expect(leaveConfirm()!.props('modelValue')).toBe(true)

      reply.resolve(group())
      await flushPromises()

      expect(leaveConfirm()!.props('modelValue')).toBe(true)
    })

    it('移った先で退会を送っている間に、前の返事が届いても、押せないまま', async () => {
      const { reply, leaveConfirm } = await leaveThenMove()
      await press('leave')
      expect(leaveGroup).toHaveBeenLastCalledWith(8)

      reply.resolve(group())
      await flushPromises()

      expect(action().attributes('disabled')).toBeDefined()
      expect(leaveConfirm()!.props('loading')).toBe(true)
    })
  })

  describe('フォーカス', () => {
    it.each(['success', 'failure'] as const)(
      '返事（%s）のあと、body にあれば立場のボタンへ移す',
      async (result) => {
        if (result === 'success') joinGroup.mockResolvedValue(group({ myStatus: 'member' }))
        else joinGroup.mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', '中の失敗'))
        await open()
        expect(document.activeElement).toBe(document.body)

        await press('join')

        await vi.waitFor(() => expect(document.activeElement).toBe(action().element))
      },
    )

    it('返事を待つ間にほかの所へ移っていたら、動かさない', async () => {
      const reply = deferred<groupsApi.Group>()
      joinGroup.mockReturnValue(reply.promise)
      await open()
      await click('[data-test="group-action"]')
      const elsewhere = document.createElement('textarea')
      document.body.append(elsewhere)
      elsewhere.focus()

      reply.resolve(group({ myStatus: 'member' }))
      await flushPromises()

      expect(action().text()).toBe('退会する')
      expect(document.activeElement).toBe(elsewhere)
    })

    it('確認を「キャンセル」で閉じたあと、立場のボタンへ移す', async () => {
      await open({ myStatus: 'member' })
      await click('[data-test="group-action"]')
      body().get<HTMLElement>('[data-test="cancel"]').element.focus()

      await click('[data-test="cancel"]')

      await vi.waitFor(() => expect(document.activeElement).toBe(action().element))
    })

    it('確認の中にフォーカスがある退会でも、返事のあと立場のボタンへ移す', async () => {
      const reply = deferred<groupsApi.Group>()
      leaveGroup.mockReturnValue(reply.promise)
      await open({ myStatus: 'member' })
      await click('[data-test="group-action"]')
      body().get<HTMLElement>('[data-test="confirm"]').element.focus()
      await click('[data-test="confirm"]')

      reply.resolve(group())
      await flushPromises()

      await vi.waitFor(() => expect(document.activeElement).toBe(action().element))
    })
  })

  describe('#114：消えたグループと、外された人の画面（実装②）', () => {
    const tabs = ['posts', 'events', 'members'] as const
    type Tab = (typeof tabs)[number]
    const reads = {
      posts: vi.mocked(postsApi.fetchGroupPosts),
      events: vi.mocked(postsApi.fetchGroupEvents),
      members: fetchMembers,
    }
    const fixed = { id: 5, name: 'SF 読書会', joinPolicy: 'approval' as const }
    const secrets = ['秘密の投稿本文', '秘密のイベント本文', '花子']
    const secretPost = post({ id: 101, content: secrets[0]!, group: fixed })
    const secretEvent = post({
      id: 102,
      type: 'event',
      content: secrets[1]!,
      group: fixed,
      event: eventSummary(),
    })
    const items = { posts: [secretPost], events: [secretEvent], members: [hanako] }
    const inPolicy = (
      joinPolicy: 'open' | 'approval',
      myStatus: groupsApi.GroupStatus | null = 'member',
    ) => group({ joinPolicy, myStatus })
    const refusal = () => new ApiError(409, 'NOT_GROUP_MEMBER', 'このグループには投稿できません')
    const serverError = () => new ApiError(500, 'INTERNAL_ERROR', '失敗')

    function noSecrets() {
      for (const text of secrets) expect(body().text()).not.toContain(text)
    }
    function hasSecrets(tab: Tab) {
      visibleText(secrets[tabs.indexOf(tab)]!)
    }
    // 前の中身を返すサーバー。続きもある
    function seeded() {
      reads.posts.mockResolvedValue({ items: items.posts, nextCursor: 'next' })
      reads.events.mockResolvedValue({ items: items.events, nextCursor: 'next' })
      reads.members.mockResolvedValue(page(items.members, 'next'))
    }
    // このあと読み直しても、何も返らない（画面に残っていないことを確かめるため）
    function emptied() {
      for (const tab of tabs) reads[tab].mockResolvedValue({ items: [], nextCursor: null })
    }
    async function select(tab: Tab) {
      await click(`#group-tab-${tab}`)
    }
    async function more(wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) {
      wrapper.getComponent(InfiniteScroll).vm.$emit('load')
      await flushPromises()
    }
    // 3つのタブを読んで、「投稿」に戻った形
    async function allTabs(joinPolicy: 'open' | 'approval' = 'approval') {
      vi.stubGlobal('innerWidth', 1280)
      fetchGroup.mockResolvedValue(inPolicy(joinPolicy))
      seeded()
      const mounted = await mountScreen('/groups/5')
      for (const tab of tabs) {
        await select(tab)
        hasSecrets(tab)
      }
      await select('posts')
      return { ...mounted, snackbar: useSnackbarStore(mounted.pinia) }
    }
    async function nothingLeft() {
      noSecrets()
      emptied()
      for (const tab of tabs) {
        await select(tab)
        noSecrets()
      }
    }
    async function type(text: string) {
      await body().get('textarea[name="content"]').setValue(text)
    }
    async function submitPost(wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) {
      await wrapper.getComponent(PostForm).get('form').trigger('submit')
      await flushPromises()
    }
    // M-01（「＋」「イベントを開く」）で断られたことを知らせる。まだないファイルなので、ここで読む
    async function emitRefused(id: number) {
      const modulePath = '../groupEvents'
      const { emitGroupRefused } = (await import(/* @vite-ignore */ modulePath)) as {
        emitGroupRefused: (id: number) => void
      }
      emitGroupRefused(id)
      await flushPromises()
    }

    it('誰でも入れるグループの管理者の「設定」も、グループの設定へのリンク', async () => {
      await open({ joinPolicy: 'open', myStatus: 'owner' })

      expect(action().attributes('href')).toBe('/groups/5/settings')
    })

    describe('一覧の読み込みが GROUP_NOT_FOUND', () => {
      it.each(tabs.flatMap((tab) => (['はじめ', '続き'] as const).map((when) => ({ tab, when }))))(
        '$tab：$when の読み込みで消えていたら「このグループは見つかりません」で、前の行を残さない',
        async ({ tab, when }) => {
          const first = tab === 'posts' ? 'members' : 'posts'
          seeded()
          if (when === 'はじめ') reads[tab].mockRejectedValue(groupNotFound())
          else
            reads[tab]
              .mockResolvedValueOnce({ items: items[tab], nextCursor: 'next' } as never)
              .mockRejectedValue(groupNotFound())
          fetchGroup.mockResolvedValue(inPolicy('approval'))
          const { wrapper } = await mountScreen(`/groups/5?tab=${when === 'はじめ' ? first : tab}`)
          if (when === 'はじめ') {
            hasSecrets(first)
            await select(tab)
          } else {
            hasSecrets(tab)
            await more(wrapper)
          }

          visibleText(NOT_FOUND)
          noSecrets()
          expect(body().text()).not.toContain('SF 読書会')
          expect(body().text()).not.toContain('読み込みに失敗しました')
          elementPresent('#group-tabpanel', false)
          expect(fetchGroup).toHaveBeenCalledTimes(1)
        },
      )

      it.each(tabs)('%s：別のグループへ移ったあとの古い返事では出さない', async (tab) => {
        const late = deferred<never>()
        seeded()
        reads[tab].mockReturnValueOnce(late.promise)
        fetchGroup.mockResolvedValue(inPolicy('approval'))
        const { router } = await mountScreen(`/groups/5?tab=${tab}`)
        fetchGroup.mockResolvedValue(group({ id: 8, name: '次のグループ', myStatus: 'member' }))
        emptied()
        await router.push(`/groups/8?tab=${tab}`)
        await flushPromises()

        late.reject(groupNotFound())
        await flushPromises()

        visibleText('次のグループ')
        expect(body().text()).not.toContain(NOT_FOUND)
      })

      it.each(tabs)('%s：一覧を空にしたあとの古い返事では出さない', async (tab) => {
        const late = deferred<never>()
        seeded()
        reads[tab].mockReturnValueOnce(late.promise)
        fetchGroup.mockResolvedValue(inPolicy('approval'))
        await mountScreen(`/groups/5?tab=${tab}`)
        // 退会の前の読み直しで、もう外れていたと分かる（一覧は空になる）
        fetchGroup.mockResolvedValue(inPolicy('approval', null))
        await click('[data-test="group-action"]')
        visibleText(LOCKED)

        late.reject(groupNotFound())
        await flushPromises()

        visibleText(LOCKED)
        expect(body().text()).not.toContain(NOT_FOUND)
      })
    })

    describe('投稿が断られたあとの読み直しが失敗', () => {
      const cases = (['open', 'approval'] as const).flatMap((joinPolicy) =>
        (['failed', 'missing'] as const).map((result) => ({ joinPolicy, result })),
      )

      it.each(cases)(
        '固定の欄：$joinPolicy × $result。一覧の扱いと、残る書きかけ・エラー・欄',
        async ({ joinPolicy, result }) => {
          const { wrapper } = await allTabs(joinPolicy)
          await type('コピーしたい文')
          vi.mocked(postsApi.createPost).mockRejectedValue(refusal())
          fetchGroup.mockRejectedValue(result === 'missing' ? groupNotFound() : serverError())

          await submitPost(wrapper)

          composerText('コピーしたい文')
          expect(body().get('.v-alert').text()).toContain('このグループには投稿できません')
          expect(body().text()).not.toContain(NOT_FOUND)
          expect(postsApi.createPost).toHaveBeenCalledTimes(1)
          // 誰でも入れるグループの読み込みの失敗だけは、そのまま。ほかは一覧を消す
          const kept = joinPolicy === 'open' && result === 'failed'
          expect(body().text().includes('読み込みに失敗しました')).toBe(!kept)
          if (kept) hasSecrets('posts')
          else await nothingLeft()
          composerText('コピーしたい文')
        },
      )

      it.each(['failed', 'missing'] as const)(
        '読み直し（%s）より後の確認が先に返っていたら、古い失敗では消さない',
        async (result) => {
          const { wrapper } = await allTabs()
          await select('members')
          await type('残す文')
          const late = deferred<groupsApi.Group>()
          vi.mocked(postsApi.createPost).mockRejectedValue(refusal())
          fetchGroup.mockReturnValueOnce(late.promise).mockResolvedValue(inPolicy('approval'))
          await submitPost(wrapper)
          reads.members.mockRejectedValueOnce(membersOnly())
          await more(wrapper)
          expect(fetchGroup).toHaveBeenCalledTimes(3)
          emptied() // 消されていたら、読み直しても戻らない

          late.reject(result === 'missing' ? groupNotFound() : serverError())
          await flushPromises()

          hasSecrets('members')
          await select('posts')
          hasSecrets('posts')
          expect(body().text()).not.toContain(NOT_FOUND)
          composerText('残す文')
        },
      )

      it('別のグループへ移ったあとの失敗では、何も消さない', async () => {
        const { wrapper, router } = await allTabs()
        await type('前のグループの文')
        const late = deferred<groupsApi.Group>()
        vi.mocked(postsApi.createPost).mockRejectedValue(refusal())
        fetchGroup.mockReturnValueOnce(late.promise)
        await submitPost(wrapper)
        fetchGroup.mockResolvedValue(group({ id: 8, name: '次のグループ', myStatus: 'member' }))
        await router.push('/groups/8')
        await flushPromises()

        late.reject(serverError())
        await flushPromises()

        visibleText('次のグループ')
        visibleText(secrets[0]!)
        expect(body().text()).not.toContain('読み込みに失敗しました')
      })
    })

    describe('M-01 で断られた知らせ（groupEvents）', () => {
      it('このグループの知らせなら読み直し、外されていたら中身を消す。書きかけは残し、送り直さない', async () => {
        await allTabs()
        await type('残す文')
        fetchGroup.mockResolvedValue(inPolicy('approval', null))

        await emitRefused(5)

        expect(fetchGroup).toHaveBeenCalledTimes(2)
        visibleText(LOCKED)
        noSecrets()
        composerText('残す文')
        elementPresent('[data-test="open-group-event"]', false)
        expect(postsApi.createPost).not.toHaveBeenCalled()
      })

      it.each(
        (['open', 'approval'] as const).flatMap((joinPolicy) =>
          (['failed', 'missing'] as const).map((result) => ({ joinPolicy, result })),
        ),
      )(
        '読み直しの失敗：$joinPolicy × $result も、固定の欄と同じ扱い',
        async ({ joinPolicy, result }) => {
          await allTabs(joinPolicy)
          await type('残す文')
          fetchGroup.mockRejectedValue(result === 'missing' ? groupNotFound() : serverError())

          await emitRefused(5)

          expect(fetchGroup).toHaveBeenCalledTimes(2)
          composerText('残す文')
          expect(body().text()).not.toContain(NOT_FOUND)
          if (joinPolicy === 'open' && result === 'failed') hasSecrets('posts')
          else {
            visibleText('読み込みに失敗しました')
            await nothingLeft()
          }
        },
      )

      it('別のグループの知らせでは、何もしない', async () => {
        await allTabs()
        fetchGroup.mockResolvedValue(inPolicy('approval', null))

        await emitRefused(8)

        expect(fetchGroup).toHaveBeenCalledTimes(1)
        hasSecrets('posts')
        elementPresent('[data-test="members-locked"]', false)
      })

      it('グループを移ったあとは、開いているグループの知らせだけで読み直す', async () => {
        const { router } = await allTabs()
        fetchGroup.mockResolvedValue(group({ id: 8, name: '次のグループ', myStatus: 'member' }))
        await router.push('/groups/8')
        await flushPromises()

        await emitRefused(5)
        expect(fetchGroup).toHaveBeenCalledTimes(2)
        await emitRefused(8)

        expect(fetchGroup).toHaveBeenCalledTimes(3)
        expect(fetchGroup).toHaveBeenLastCalledWith(8)
      })

      it('画面を離れたあとは、読み直さない', async () => {
        const { router } = await allTabs()
        await router.push('/no-such-page')
        await flushPromises()

        await emitRefused(5)

        expect(fetchGroup).toHaveBeenCalledTimes(1)
      })
    })

    // 退会の前後の読み直し（A）より後に始めた確認（B）が、先に返る
    describe('退会の前後の読み直しと、返事の順の入れ替わり', () => {
      const alertUnderButton = () => body().find('.head [role="alert"]')
      const confirmShown = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
        wrapper
          .findAllComponents(ConfirmDialog)
          .find((dialog) => dialog.props('confirmLabel') === '退会する')
          ?.props('modelValue') === true

      async function overtaken(
        wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper'],
        newer: groupsApi.Group,
      ) {
        fetchGroup.mockResolvedValueOnce(newer)
        reads.members.mockRejectedValueOnce(membersOnly())
        await more(wrapper)
      }

      async function beforeConfirm() {
        const mounted = await allTabs()
        await select('members')
        const late = deferred<groupsApi.Group>()
        fetchGroup.mockReturnValueOnce(late.promise)
        await click('[data-test="group-action"]')
        expect(action().attributes('disabled')).toBeDefined()
        return { ...mounted, late }
      }

      it('確認の前：あとの確認で「外れた」と分かっていたら、古い返事で確認を開かず、戻さない', async () => {
        const { wrapper, late } = await beforeConfirm()
        await overtaken(wrapper, inPolicy('approval', null))

        late.resolve({ ...inPolicy('approval'), applicationsToCancel: 1 })
        await flushPromises()

        expect(confirmShown(wrapper)).toBe(false)
        visibleText(LOCKED)
        noSecrets()
        expect(action().text()).toBe('参加を申請する')
        expect(action().attributes('disabled')).toBeUndefined()
        expect(leaveGroup).not.toHaveBeenCalled()
      })

      it.each(['成功', '500', '404'] as const)(
        '確認の前：古い返事（%s）は使わず、確認も文も出さない。ボタンはまた押せる',
        async (result) => {
          const { wrapper, late } = await beforeConfirm()
          await overtaken(wrapper, inPolicy('approval'))

          if (result === '成功') late.resolve({ ...inPolicy('approval'), applicationsToCancel: 1 })
          else late.reject(result === '500' ? serverError() : groupNotFound())
          await flushPromises()

          expect(confirmShown(wrapper)).toBe(false)
          expect(alertUnderButton().exists()).toBe(false)
          expect(body().text()).not.toContain(NOT_FOUND)
          expect(action().text()).toBe('退会する')
          expect(action().attributes('disabled')).toBeUndefined()
          fetchGroup.mockResolvedValue(inPolicy('approval'))
          await click('[data-test="group-action"]')
          expect(confirmShown(wrapper)).toBe(true)
        },
      )

      async function afterFailedLeave() {
        const mounted = await allTabs()
        await select('members')
        await type('残す文')
        leaveGroup.mockRejectedValue(new ApiError(503, 'INTERNAL_ERROR', '失敗'))
        const late = deferred<groupsApi.Group>()
        fetchGroup.mockResolvedValueOnce(inPolicy('approval')).mockReturnValueOnce(late.promise)
        await press('leave')
        expect(leaveGroup).toHaveBeenCalledTimes(1)
        expect(fetchGroup).toHaveBeenCalledTimes(3)
        return { ...mounted, late }
      }

      it.each(['removed', '500', '404'] as const)(
        '返事が届かなかった退会の確かめ直し：古い返事（%s）は使わない',
        async (result) => {
          const { wrapper, late, snackbar } = await afterFailedLeave()
          await overtaken(wrapper, inPolicy('approval'))
          emptied() // 消されていたら、読み直しても戻らない

          if (result === 'removed') late.resolve(inPolicy('approval', null))
          else late.reject(result === '500' ? serverError() : groupNotFound())
          await flushPromises()

          expect(snackbar.message).not.toBe('グループを退会しました')
          expect(body().text()).not.toContain(NOT_FOUND)
          expect(action().text()).toBe('退会する')
          expect(action().attributes('disabled')).toBeUndefined()
          expect(confirmShown(wrapper)).toBe(false)
          composerText('残す文')
          await select('posts')
          hasSecrets('posts')
          expect(leaveGroup).toHaveBeenCalledTimes(1)
        },
      )

      it('返事が届かなかった退会の確かめ直し：「外れた」のあとに古い「メンバー」が届いても戻さない', async () => {
        const { wrapper, late } = await afterFailedLeave()
        await overtaken(wrapper, inPolicy('approval', null))

        late.resolve(inPolicy('approval'))
        await flushPromises()

        visibleText(LOCKED)
        noSecrets()
        expect(action().text()).toBe('参加を申請する')
        expect(action().attributes('disabled')).toBeUndefined()
        expect(confirmShown(wrapper)).toBe(false)
      })
    })
  })
})
