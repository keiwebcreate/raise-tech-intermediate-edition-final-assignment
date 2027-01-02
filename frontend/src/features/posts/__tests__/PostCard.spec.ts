import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import type { EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useComposerStore } from '@/features/posts/composerStore'
import * as likeApi from '@/features/likes/likeApi'
import PostCard from '@/features/posts/PostCard.vue'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { book } from '../../books/__tests__/fixtures'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { post } from './fixtures'
import { collectPostEvents, mountPart } from './mountPosts'
import { eventDetail, eventSummary } from '../../events/__tests__/fixtures'
import * as eventsApi from '@/features/events/eventsApi'
import { useAuthStore } from '@/features/auth/authStore'
import { postDetail } from './fixtures'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { mdiAccountGroup } from '@mdi/js'
import { approvalGroup, openGroup, deferred } from './postPlaceHelpers'
import { copySource, copyFields, type CopyFixture } from '../../events/__tests__/copyFixtures'
import { mockRepostRequests } from './repostHelpers'
import { mdiRepeatVariant } from '@mdi/js'
import { checkArticleRenderErrors } from '../../articles/__tests__/renderErrors'
import {
  articleCard,
  articleDetail,
  articlePost,
  articlePostDetail,
} from '../../articles/__tests__/fixtures'

vi.mock('@/features/likes/likeApi')
vi.mock('@/features/posts/postsApi')
vi.mock('@/features/events/eventsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/events/eventsApi')>()),
  cancelEvent: vi.fn<(postId: number) => Promise<eventsApi.EventDetail>>(),
  fetchEventCopy: vi.fn<(postId: number) => Promise<CopyFixture>>(),
}))

describe('PostCard（投稿1件）', () => {
  let scope: EffectScope | undefined

  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-27T02:03:00.000Z'))
  })
  afterEach(() => {
    scope?.stop()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('記事', () => {
    checkArticleRenderErrors()
    it('一覧に記事カードだけを1つ出す', async () => {
      const { wrapper } = await mountPart(PostCard, { post: articlePost() })
      expect(wrapper.findAll('[data-test="article-card"]')).toHaveLength(1)
      expect(wrapper.find('[data-test="content"]').exists()).toBe(false)
      expect(wrapper.find('[data-test="article-body"]').exists()).toBe(false)
    })

    it.each([
      '[data-test="article-title"]',
      '[data-test="article-card"] img',
      '[data-test="read-more"]',
    ])('%sを押すと詳細へ1回だけ移る', async (selector) => {
      const { wrapper, router } = await mountPart(PostCard, { post: articlePost() })
      const push = vi.spyOn(router, 'push')
      await wrapper.get(selector).trigger('click', { button: 0 })
      await flushPromises()
      expect(push).toHaveBeenCalledTimes(1)
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/posts/1'))
    })

    it.each([null, '2026-12-27T02:01:00.000Z'])(
      '全文は題名→人→日時→本文→本→いいねの順で日時は1つ（editedAt=%s）',
      async (editedAt) => {
        const { wrapper } = await mountPart(PostCard, {
          post: articlePostDetail({ book, editedAt }),
          detail: true,
        })
        const parts = [
          '[data-test="article-title"]',
          '[data-test="author"]',
          '.exact',
          '[data-test="article-body"]',
          `a[href="/books/${book.id}"]`,
          '[data-test="like"]',
        ].map((selector) => wrapper.get(selector).element)
        for (let index = 1; index < parts.length; index++) {
          expect(
            parts[index - 1]!.compareDocumentPosition(parts[index]!) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          ).toBeTruthy()
        }
        expect(wrapper.findAll('.exact')).toHaveLength(1)
        expect(wrapper.get('.exact').text()).toContain('2026年12月27日 11:00')
        expect(wrapper.get('[data-test="reading-time"]').text()).toBe('約5分で読めます')
        expect(wrapper.text().includes('編集済み')).toBe(editedAt !== null)
        expect(wrapper.find('[data-test="content"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="article-card"]').exists()).toBe(false)
      },
    )

    it.each([0, 2])('画像%sから開き、矢印で移り、閉じると押したボタンに戻る', async (index) => {
      const { wrapper, router } = await mountPart(PostCard, {
        post: articlePostDetail(),
        detail: true,
      })
      const button = wrapper.findAll('[data-test="article-image"]')[index]!
      await button.trigger('click')
      await flushPromises()
      const urls = [
        articleDetail().headerImageUrl,
        'https://s3.example/articles/a.webp?signature=a',
        'https://s3.example/articles/b.webp?signature=b',
      ]
      expect(body().get('img.large').attributes('src')).toBe(urls[index])
      await click(`[data-test="${index === 0 ? 'next' : 'previous'}-image"]`)
      expect(body().get('img.large').attributes('src')).toBe(urls[1])
      await click('[data-test="close-viewer"]')
      expect(document.activeElement).toBe(button.element)
      expect(router.currentRoute.value.path).toBe('/search')
    })

    it('自分の記事には編集と削除を出す', async () => {
      await mountPart(PostCard, { post: articlePost() })
      await click('[data-test="menu"]')
      expect(body().find('[data-test="delete"]').exists()).toBe(true)
      expect(body().find('[data-test="edit"]').exists()).toBe(true)
    })

    it('記事の編集は専用ページへ移り、M-01 と fetchPost を使わない', async () => {
      const { router, pinia } = await mountPart(PostCard, { post: articlePost() })
      await click('[data-test="menu"]')
      await click('[data-test="edit"]')
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/articles/1/edit'))
      expect(useComposerStore(pinia).target).toBeNull()
      expect(postsApi.fetchPost).not.toHaveBeenCalled()
    })

    it('ほかの人の記事には編集を出さない', async () => {
      await mountPart(PostCard, { post: articlePost({ mine: false, canDelete: true }) })
      await click('[data-test="menu"]')
      expect(body().find('[data-test="edit"]').exists()).toBe(false)
    })

    it('ふつうの投稿の編集は残る', async () => {
      await mountPart(PostCard, { post: post() })
      await click('[data-test="menu"]')
      expect(body().get('[data-test="edit"]').text()).toBe('編集')
    })

    it.each([true, false])('削除の確認は記事の文言（本人=%s）', async (mine) => {
      await mountPart(PostCard, { post: articlePost({ mine, canDelete: true }) })
      await click('[data-test="menu"]')
      await click('[data-test="delete"]')
      expect(body().text()).toContain(
        mine
          ? 'この記事を削除しますか？ コメントといいねも消えます'
          : 'たろうさんの記事を削除しますか？（グループの管理者として削除します）',
      )
      expect(postsApi.deletePost).not.toHaveBeenCalled()
    })

    it('消したあとに記事の文言と削除の知らせを出す', async () => {
      vi.mocked(postsApi.deletePost).mockResolvedValue()
      const collected = collectPostEvents()
      scope = collected.scope
      const { pinia } = await mountPart(PostCard, { post: articlePost() })
      await click('[data-test="menu"]')
      await click('[data-test="delete"]')
      await click('[data-test="confirm"]')
      expect(postsApi.deletePost).toHaveBeenCalledExactlyOnceWith(1)
      expect(collected.events).toEqual([{ type: 'deleted', id: 1 }])
      expect(useSnackbarStore(pinia).message).toBe('記事を削除しました')
    })

    it.each([
      ['book', `a[href="/books/${book.id}"]`, book.title],
      ['group', '[data-test="post-group"]', approvalGroup.name],
      ['repost', '[data-test="reposted-by"]', '花子さんがリポスト'],
    ] as const)('%s付きでも記事カードを出す', async (kind, selector, text) => {
      const { wrapper } = await mountPart(PostCard, {
        post: articlePost({
          article: articleCard(),
          ...(kind === 'book' ? { book } : {}),
          ...(kind === 'group' ? { group: approvalGroup } : {}),
        }),
        ...(kind === 'repost'
          ? { repostedBy: { id: 2, username: 'hanako', displayName: '花子', iconUrl: null } }
          : {}),
      })
      expect(wrapper.findAll('[data-test="article-card"]')).toHaveLength(1)
      expect(wrapper.get(selector).text()).toContain(text)
    })
  })

  describe('イベントの複製', () => {
    const sourcePost = () =>
      post({ id: 92, type: 'event', event: eventSummary({ myRole: 'host' }) })
    async function openCopy() {
      const mounted = await mountPart(PostCard, { post: sourcePost() })
      await click('[data-test="menu"]')
      await click('[data-test="copy"]')
      return { ...mounted, composer: useComposerStore(mounted.pinia) }
    }

    it.each(['open', 'full', 'closed', 'ongoing', 'ended', 'canceled'] as const)(
      '%s でも開催者の複製を出す',
      async (status) => {
        await mountPart(PostCard, {
          post: post({ type: 'event', event: eventSummary({ status }) }),
        })
        await click('[data-test="menu"]')
        expect(body().get('[data-test="copy"]').text()).toBe('複製')
      },
    )

    it.each([
      post(),
      post({ mine: false, canDelete: true, type: 'event', event: eventSummary() }),
      post({ mine: false, canDelete: false, type: 'event', event: eventSummary() }),
    ])('ふつうの投稿・他人のイベントには複製を出さない（mine=$mine）', async (target) => {
      const { wrapper } = await mountPart(PostCard, { post: target })
      if (wrapper.find('[data-test="menu"]').exists()) await click('[data-test="menu"]')
      expect(body().find('[data-test="copy"]').exists()).toBe(false)
    })

    it('投稿 id で複製元だけを読み、写した下書きを開き、詳細へは移らない', async () => {
      vi.mocked(eventsApi.fetchEventCopy).mockResolvedValue(copySource())
      const { composer, router } = await openCopy()
      expect(eventsApi.fetchEventCopy).toHaveBeenCalledExactlyOnceWith(92)
      expect(postsApi.fetchPost).not.toHaveBeenCalled()
      expect(composer.target).toEqual({
        mode: 'create',
        kind: 'event',
        content: '写した説明',
        book,
        event: copyFields(),
      })
      expect(router.currentRoute.value.path).toBe('/search')
    })

    it.each([false, true])('閉じた後のフォーカス（他の欄=%s）', async (elsewhere) => {
      vi.mocked(eventsApi.fetchEventCopy).mockResolvedValue(copySource())
      const { composer, wrapper } = await openCopy()
      const input = document.createElement('input')
      document.body.append(input)
      if (elsewhere) input.focus()
      else (document.activeElement as HTMLElement | null)?.blur()
      composer.close()
      await flushPromises()
      expect(document.activeElement).toBe(
        elsewhere ? input : wrapper.get('[data-test="menu"]').element,
      )
    })

    it.each(['edit', 'copy'] as const)(
      '%s を読んでいる間は、反対の読み込みを始めない',
      async (first) => {
        const pendingCopy = deferred<CopyFixture>()
        const pendingEdit = deferred<postsApi.PostDetail>()
        vi.mocked(eventsApi.fetchEventCopy).mockReturnValue(pendingCopy.promise)
        vi.mocked(postsApi.fetchPost).mockReturnValue(pendingEdit.promise)
        const { wrapper } = await mountPart(PostCard, { post: sourcePost() })
        await click('[data-test="menu"]')
        await click(`[data-test="${first}"]`)
        await wrapper.get('[data-test="menu"]').trigger('click')
        await flushPromises()
        await click(`[data-test="${first === 'edit' ? 'copy' : 'edit'}"]`)
        expect(eventsApi.fetchEventCopy).toHaveBeenCalledTimes(first === 'copy' ? 1 : 0)
        expect(postsApi.fetchPost).toHaveBeenCalledTimes(first === 'edit' ? 1 : 0)
      },
    )

    it.each([404, 409])('%s：404だけ削除を知らせる', async (status) => {
      const collected = collectPostEvents()
      scope = collected.scope
      vi.mocked(eventsApi.fetchEventCopy).mockRejectedValue(
        new ApiError(
          status,
          status === 404 ? 'POST_NOT_FOUND' : 'USER_CHANGED',
          status === 404
            ? 'この投稿は見つかりません'
            : '別のアカウントに切り替わっています。ページを読み込み直してください',
        ),
      )
      const { composer, pinia } = await openCopy()
      expect(collected.events).toEqual(status === 404 ? [{ type: 'deleted', id: 92 }] : [])
      expect(composer.target).toBeNull()
      expect(useSnackbarStore(pinia).message).toBe(
        status === 404
          ? 'この投稿は見つかりません'
          : '別のアカウントに切り替わっています。ページを読み込み直してください',
      )
      expect(eventsApi.fetchEventCopy).toHaveBeenCalledTimes(1)
    })

    it.each([true, false])(
      '別の投稿 id に替わったら、古い返事（成功=%s）を使わない',
      async (success) => {
        const pending = deferred<CopyFixture>()
        vi.mocked(eventsApi.fetchEventCopy).mockReturnValue(pending.promise)
        const { wrapper, composer, pinia } = await openCopy()
        const collected = collectPostEvents()
        scope = collected.scope
        await wrapper.setProps({ post: { ...sourcePost(), id: 93 } })
        if (success) pending.resolve(copySource())
        else pending.reject(new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'))
        await flushPromises()
        expect(composer.target).toBeNull()
        expect(collected.events).toEqual([])
        expect(useSnackbarStore(pinia).visible).toBe(false)
      },
    )
  })

  describe('リポストのボタン', () => {
    beforeEach(() => mockRepostRequests())
    afterEach(() => vi.restoreAllMocks())

    it.each([false, true])('コメント・リポスト・いいねの順（詳細=%s）', async (detail) => {
      const { wrapper } = await mountPart(PostCard, {
        post: detail ? postDetail() : post(),
        detail,
      })
      expect(
        wrapper
          .findAll('[data-test="comment-count"], [data-test="repost"], [data-test="like"]')
          .map((button) => button.attributes('data-test')),
      ).toEqual(['comment-count', 'repost', 'like'])
    })

    it.each(['矢印', '数', '薄いボタン'] as const)(
      '%sを押しても投稿詳細へ移らない',
      async (kind) => {
        const { wrapper, router } = await mountPart(PostCard, {
          post: post({ repostCount: 2, canRepost: kind !== '薄いボタン' }),
        })
        await wrapper
          .get(`[data-test="${kind === '数' ? 'repost-count' : 'repost'}"]`)
          .trigger('click')
        await flushPromises()
        expect(router.currentRoute.value.path).toBe('/search')
      },
    )
  })

  describe('リポストした人', () => {
    const other = { id: 2, username: 'hanako', displayName: '花子', iconUrl: null }
    it('ほかの人の名前と矢印をカードの先頭、グループ名より上に出す', async () => {
      const { wrapper } = await mountPart(PostCard, {
        post: post({ group: openGroup }),
        repostedBy: other,
      })
      const link = wrapper.get('[data-test="reposted-by"]')
      expect(link.text()).toBe('花子さんがリポスト')
      expect(link.find(`path[d="${mdiRepeatVariant}"]`).exists()).toBe(true)
      expect(
        link.element.compareDocumentPosition(wrapper.get('[data-test="post-group"]').element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        link.element.compareDocumentPosition(wrapper.get('[data-test="author"]').element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })
    it('自分ならリポストしました', async () => {
      const { wrapper } = await mountPart(PostCard, { post: post(), repostedBy: post().author })
      expect(wrapper.get('[data-test="reposted-by"]').text()).toBe('リポストしました')
    })
    it('渡さなければリポストした人を出さない', async () => {
      const { wrapper } = await mountPart(PostCard, { post: post() })
      expect(wrapper.find('[data-test="reposted-by"]').exists()).toBe(false)
    })
    it('行全体はリポストした人へのリンクで、投稿詳細へ移らない', async () => {
      const { wrapper, router } = await mountPart(PostCard, { post: post(), repostedBy: other })
      const link = wrapper.get('[data-test="reposted-by"]')
      expect(link.element.tagName).toBe('A')
      expect(link.attributes('href')).toBe('/users/hanako')
      await link.trigger('click', { button: 0 })
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/hanako'))
    })
    it('HTMLの表示名を文字で出す', async () => {
      const displayName = '<img src=x onerror=alert(1)>'
      const { wrapper } = await mountPart(PostCard, {
        post: post(),
        repostedBy: { ...other, displayName },
      })
      const link = wrapper.get('[data-test="reposted-by"]')
      expect(link.text()).toBe(`${displayName}さんがリポスト`)
      expect(link.find('img').exists()).toBe(false)
    })
  })

  describe('グループの表示（#103）', () => {
    it.each([true, false, undefined])('hideGroup=%s のときのグループ名', async (hideGroup) => {
      const { wrapper } = await mountPart(PostCard, {
        post: post({ group: openGroup }),
        hideGroup,
      })
      expect(wrapper.find('[data-test="post-group"]').exists()).toBe(!hideGroup)
      expect(wrapper.text().includes(openGroup.name)).toBe(!hideGroup)
      expect(wrapper.text()).toContain(post().content)
    })
    it.each([false, true])('外の投稿はリンクを出さない（詳細=%s）', async (detail) => {
      const { wrapper } = await mountPart(PostCard, { post: post(), detail })
      expect(wrapper.find('[data-test="post-group"]').exists()).toBe(false)
    })

    it.each(
      [openGroup, approvalGroup].flatMap((group) =>
        [false, true].map((detail) => ({ group, detail })),
      ),
    )('$group.joinPolicy のリンク、名前の上と行き先（詳細=$detail）', async ({ group, detail }) => {
      const target = detail ? postDetail({ group }) : post({ group })
      const { wrapper, router } = await mountPart(PostCard, { post: target, detail })
      const link = wrapper.get('[data-test="post-group"]')
      expect(link.text()).toContain(group.name)
      expect(link.attributes('href')).toBe(`/groups/${group.id}`)
      expect(link.find(`path[d="${mdiAccountGroup}"]`).exists()).toBe(true)
      expect(
        link.element.compareDocumentPosition(wrapper.get('[data-test="author"]').element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      await link.trigger('click', { button: 0 })
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe(`/groups/${group.id}`))
    })

    it('グループ名を HTML として描かず文字で出す', async () => {
      const name = '<img src=x onerror=alert(1)>'
      const { wrapper } = await mountPart(PostCard, {
        post: post({ group: { ...openGroup, name } }),
      })
      const link = wrapper.get('[data-test="post-group"]')
      expect(link.text()).toContain(name)
      expect(link.find('img').exists()).toBe(false)
    })

    it.each([false, true])('承認制の鍵と読み上げ（詳細=%s）', async (detail) => {
      const { wrapper } = await mountPart(PostCard, {
        post: post({ group: approvalGroup }),
        detail,
      })
      const link = wrapper.get('[data-test="post-group"]')
      expect(link.attributes('aria-label')).toBe(`${approvalGroup.name}（承認制）`)
      expect(link.findAll('svg')).toHaveLength(2)
    })
  })

  describe('管理者の削除確認（#103、5.5）', () => {
    const cases = [
      { label: 'ふつう', event: null, active: false },
      ...(['open', 'full', 'closed', 'ongoing', 'ended', 'canceled'] as const).map((status) => ({
        label: status,
        event: eventSummary({ status }),
        active: status !== 'ended' && status !== 'canceled',
      })),
    ]
    it.each(cases.flatMap((entry) => [false, true].map((mine) => ({ ...entry, mine }))))(
      '$label、本人=$mine の文を使い、削除の動きと成功の文は変えない',
      async ({ event, active, mine }) => {
        const collected = collectPostEvents()
        scope = collected.scope
        const target = post({
          group: openGroup,
          mine,
          canDelete: true,
          type: event ? 'event' : 'normal',
          event,
        })
        const { pinia } = await mountPart(PostCard, { post: target })
        await click('[data-test="menu"]')
        await click('[data-test="delete"]')
        const original = mine
          ? active
            ? 'この投稿を削除しますか？ コメントといいね、参加の申し込みも消えます'
            : 'この投稿を削除しますか？ コメントといいねも消えます'
          : `${target.author.displayName}さんの投稿を削除しますか？${active ? ' 参加の申し込みも消えます' : ''}（グループの管理者として削除します）`
        const expected =
          original + (active ? '。参加者とキャンセル待ちの人には、中止として通知します' : '')
        expect(body().get('[aria-label="確認"]').text()).toContain(expected)
        expect(body().get('[aria-label="確認"]').text().includes('通知します')).toBe(active)
        expect(postsApi.deletePost).not.toHaveBeenCalled()
        await click('[data-test="confirm"]')
        expect(postsApi.deletePost).toHaveBeenCalledExactlyOnceWith(target.id)
        expect(collected.events).toEqual([{ type: 'deleted', id: target.id }])
        expect(useSnackbarStore(pinia).message).toBe('投稿を削除しました')
      },
    )
  })

  describe('通知する確認文（#108）', () => {
    it.each(
      [false, true].flatMap((mine) =>
        [0, 3].map((participantCount) => ({ mine, participantCount })),
      ),
    )(
      '未終了イベントの削除は本人=$mine 参加者=$participantCount 人でも通知する文を出す',
      async ({ mine, participantCount }) => {
        const target = post({
          mine,
          canDelete: true,
          group: openGroup,
          type: 'event',
          event: eventSummary({ participantCount, waitingCount: 0 }),
        })
        await mountPart(PostCard, { post: target })
        await click('[data-test="menu"]')
        await click('[data-test="delete"]')
        const original = mine
          ? 'この投稿を削除しますか？ コメントといいね、参加の申し込みも消えます'
          : `${target.author.displayName}さんの投稿を削除しますか？ 参加の申し込みも消えます（グループの管理者として削除します）`
        expect(body().get('[aria-label="確認"]').text()).toContain(
          `${original}。参加者とキャンセル待ちの人には、中止として通知します`,
        )
        expect(postsApi.deletePost).not.toHaveBeenCalled()
      },
    )

    it.each([0, 3])('中止は参加者%i人でも通知する文を出す', async (participantCount) => {
      await mountPart(PostCard, {
        post: post({ type: 'event', event: eventSummary({ participantCount, waitingCount: 0 }) }),
      })
      await click('[data-test="menu"]')
      await click('[data-test="call-off"]')
      expect(body().get('[aria-label="確認"]').text()).toContain(
        'このイベントを中止しますか？ 中止は取り消せません。参加者とキャンセル待ちの人に通知します',
      )
      expect(eventsApi.cancelEvent).not.toHaveBeenCalled()
    })
  })

  describe('イベントのカード（#83）', () => {
    it('本文と画像の下にイベントを出し、課題本のリンクはカードの中の1つだけ', async () => {
      const { wrapper } = await mountPart(PostCard, {
        post: post({
          type: 'event',
          event: eventSummary(),
          book,
          media: [{ type: 'image', key: 'posts/1/a.webp', url: 'https://example.com/a.webp' }],
        }),
      })
      const event = wrapper.get('[data-test="event-card"]')
      expect(
        wrapper.get('[data-test="content"]').element.compareDocumentPosition(event.element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        wrapper
          .get('img[src="https://example.com/a.webp"]')
          .element.compareDocumentPosition(event.element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(wrapper.findAll(`a[href="/books/${book.id}"]`)).toHaveLength(1)
      expect(event.find(`a[href="/books/${book.id}"]`).exists()).toBe(true)
    })

    it('自分の募集中イベントでは編集・中止する・削除を出す', async () => {
      await mountPart(PostCard, { post: post({ type: 'event', event: eventSummary() }) })
      await click('[data-test="menu"]')
      expect(body().get('[data-test="edit"]').text()).toBe('編集')
      expect(body().get('[data-test="call-off"]').text()).toBe('中止する')
      expect(body().get('[data-test="delete"]').text()).toBe('削除')
    })

    it('一覧のイベントの題名を押すと投稿の詳細へ移る', async () => {
      const mounted = await mountPart(PostCard, {
        post: post({ type: 'event', event: eventSummary() }),
      })
      await mounted.wrapper.get('[data-test="event-title"]').trigger('click')
      await vi.waitFor(() => expect(path(mounted)).toBe('/posts/1'))
    })

    it('課題本を押すと本へ移り、投稿詳細へは移らない', async () => {
      const mounted = await mountPart(PostCard, {
        post: post({ type: 'event', event: eventSummary(), book }),
      })
      await mounted.wrapper
        .get('[data-test="event-card"] a[href="/books/7"]')
        .trigger('click', { button: 0 })
      await vi.waitFor(() => expect(path(mounted)).toBe('/books/7'))
    })

    it('イベントの知らせを同じ名前で親へ渡す', async () => {
      const { wrapper } = await mountPart(PostCard, {
        post: post({ type: 'event', event: eventDetail() }),
        detail: true,
      })
      const result = eventDetail({ myRole: 'participating' })
      const card = wrapper.getComponent({ name: 'EventCard' })
      card.vm.$emit('event-change', result)
      card.vm.$emit('event-stale')
      await flushPromises()
      expect(wrapper.emitted('event-change')).toEqual([[result]])
      expect(wrapper.emitted('event-stale')).toEqual([[]])
    })
  })

  describe('イベントの管理（#92）', () => {
    const target = () => post({ type: 'event', event: eventSummary() })
    const detail = () =>
      postDetail({
        type: 'event',
        event: eventDetail({ myRole: 'host', onlineUrl: 'https://secret.example/host' }),
      })
    async function openAction(action: 'edit' | 'call-off' | 'delete', detailed = false) {
      const mounted = await mountPart(PostCard, { post: target(), detail: detailed })
      const collected = collectPostEvents()
      scope = collected.scope
      await click('[data-test="menu"]')
      await click(`[data-test="${action}"]`)
      return { ...mounted, events: collected.events }
    }

    it.each([
      ['open', ['edit', 'copy', 'call-off', 'delete']],
      ['full', ['edit', 'copy', 'call-off', 'delete']],
      ['closed', ['edit', 'copy', 'call-off', 'delete']],
      ['ongoing', ['copy', 'call-off', 'delete']],
      ['ended', ['copy', 'delete']],
      ['canceled', ['copy', 'delete']],
    ] as const)('%s のメニューを順番どおり出す', async (status, expected) => {
      await mountPart(PostCard, { post: post({ type: 'event', event: eventSummary({ status }) }) })
      await click('[data-test="menu"]')
      expect(
        body()
          .findAll('.v-list-item[data-test]')
          .map((item) => item.attributes('data-test')),
      ).toEqual(expected)
    })

    it('ほかの人のイベントは canDelete でも削除だけ', async () => {
      await mountPart(PostCard, {
        post: post({ type: 'event', mine: false, canDelete: true, event: eventSummary() }),
      })
      await click('[data-test="menu"]')
      expect(
        body()
          .findAll('.v-list-item[data-test]')
          .map((item) => item.attributes('data-test')),
      ).toEqual(['delete'])
    })

    it('ふつうの投稿は中止を出さず、読み直さず編集を開く', async () => {
      const { pinia } = await mountPart(PostCard, { post: post() })
      await click('[data-test="menu"]')
      expect(body().find('[data-test="call-off"]').exists()).toBe(false)
      await click('[data-test="edit"]')
      expect(postsApi.fetchPost).not.toHaveBeenCalled()
      expect(useComposerStore(pinia).target).toEqual({ mode: 'edit', post: post() })
    })

    it('一覧のオンラインイベントは詳細を読んで URL ごと編集へ渡す', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(detail())
      const { pinia, router } = await openAction('edit')
      expect(postsApi.fetchPost).toHaveBeenCalledExactlyOnceWith(1)
      expect(useComposerStore(pinia).target).toEqual({ mode: 'edit', post: detail() })
      expect(router.currentRoute.value.path).toBe('/search')
    })

    it.each(['編集できる', '中止済み', '404', '500'] as const)(
      '編集の読み直し中に別の投稿入力を開いたら、%sの返事でも差し替えず通知しない',
      async (result) => {
        let finish!: (value: postsApi.PostDetail) => void
        let reject!: (error: ApiError) => void
        vi.mocked(postsApi.fetchPost).mockReturnValueOnce(
          new Promise((resolve, fail) => {
            finish = resolve
            reject = fail
          }),
        )
        const { pinia, events } = await openAction('edit')
        const composer = useComposerStore(pinia)
        const draft = { content: '別の投稿の書きかけ' }
        composer.openNew(draft)
        const message = useSnackbarStore(pinia).message
        if (result === '404' || result === '500') {
          reject(
            new ApiError(
              result === '404' ? 404 : 500,
              result === '404' ? 'POST_NOT_FOUND' : 'INTERNAL_ERROR',
              '取得の失敗',
            ),
          )
        } else {
          finish(
            result === '中止済み'
              ? postDetail({ ...detail(), event: eventDetail({ status: 'canceled' }) })
              : detail(),
          )
        }
        await flushPromises()
        expect(composer.target).toEqual({ mode: 'create', ...draft })
        expect(useSnackbarStore(pinia).message).toBe(message)
        expect(events).toEqual([])
      },
    )

    it('イベント編集を閉じると「…」へフォーカスを戻す', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(detail())
      const { pinia, wrapper } = await openAction('edit')
      expect(useComposerStore(pinia).target).toEqual({ mode: 'edit', post: detail() })
      // 閉じたモーダルの入力が消えて、フォーカスの行き先がなくなった状況。
      const input = document.createElement('input')
      document.body.append(input)
      input.focus()
      input.remove()
      useComposerStore(pinia).close()
      await flushPromises()
      expect(document.activeElement).toBe(wrapper.get('[data-test="menu"]').element)
    })

    it('イベント編集を閉じても、ほかの入力へ移っていたフォーカスは動かさない', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(detail())
      const { pinia } = await openAction('edit')
      const input = document.createElement('input')
      document.body.append(input)
      input.focus()
      useComposerStore(pinia).close()
      await flushPromises()
      expect(document.activeElement).toBe(input)
    })

    it('編集を2回押しても読むのは1回で、返事までは開かない', async () => {
      let finish!: (value: postsApi.PostDetail) => void
      vi.mocked(postsApi.fetchPost).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      const { wrapper, pinia } = await mountPart(PostCard, { post: target() })
      await click('[data-test="menu"]')
      const edit = body().get('[data-test="edit"]')
      await edit.trigger('click')
      await edit.trigger('click')
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(1)
      expect(useComposerStore(pinia).target).toBeNull()
      expect(wrapper.exists()).toBe(true)
      finish(detail())
      await flushPromises()
      expect(useComposerStore(pinia).target).toEqual({ mode: 'edit', post: detail() })
    })

    it.each([
      ['canceled', 'このイベントは中止されました'],
      ['ongoing', '開始したイベントは取り消し・変更できません'],
      ['ended', '開始したイベントは取り消し・変更できません'],
    ] as const)(
      '編集前の読み直しで %s なら開かず、安全な updated を知らせる',
      async (status, message) => {
        vi.mocked(postsApi.fetchPost).mockResolvedValue(
          postDetail({
            ...detail(),
            event: eventDetail({
              status,
              onlineUrl: 'https://secret.example/host',
              participantsPreview: [post().author],
            }),
          }),
        )
        const { pinia, events } = await openAction('edit')
        expect(useComposerStore(pinia).target).toBeNull()
        expect(useSnackbarStore(pinia).message).toBe(message)
        expect(events).toHaveLength(1)
        expect(events[0]).toMatchObject({ type: 'updated', post: { event: { status } } })
        if (events[0]?.type !== 'updated') throw new Error('updated が必要')
        expect(events[0].post.event).not.toHaveProperty('onlineUrl')
        expect(events[0].post.event).not.toHaveProperty('participantsPreview')
      },
    )

    it.each(['本人でない', 'event がない'])(
      '読み直した投稿が%sなら開かず、知らせない',
      async (kind) => {
        vi.mocked(postsApi.fetchPost).mockResolvedValue(
          kind === '本人でない' ? postDetail({ ...detail(), mine: false }) : postDetail(),
        )
        const { pinia, events } = await openAction('edit')
        expect(useComposerStore(pinia).target).toBeNull()
        expect(useSnackbarStore(pinia).message).toBe('読み込みに失敗しました')
        expect(events).toEqual([])
      },
    )

    it.each([
      [
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
        'この投稿は見つかりません',
        true,
      ],
      [new ApiError(500, 'INTERNAL_ERROR', '失敗'), '読み込みに失敗しました', false],
      [new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE), '読み込みに失敗しました', false],
    ] as const)('編集前の取得失敗 %s', async (error, message, deleted) => {
      vi.mocked(postsApi.fetchPost).mockRejectedValue(error)
      const { pinia, events } = await openAction('edit')
      expect(useComposerStore(pinia).target).toBeNull()
      expect(useSnackbarStore(pinia).message).toBe(message)
      expect(events).toEqual(deleted ? [{ type: 'deleted', id: 1 }] : [])
    })

    it.each(['unmount', 'account'])(
      '編集の待機中に %s なら返事を使わず文言も出さない',
      async (change) => {
        let finish!: (value: postsApi.PostDetail) => void
        vi.mocked(postsApi.fetchPost).mockReturnValueOnce(
          new Promise((resolve) => {
            finish = resolve
          }),
        )
        const { wrapper, pinia, events } = await openAction('edit')
        if (change === 'unmount') wrapper.unmount()
        else {
          const auth = useAuthStore(pinia)
          auth.user = { ...auth.user!, id: 99 }
        }
        const previousMessage = useSnackbarStore(pinia).message
        finish(detail())
        await flushPromises()
        expect(useComposerStore(pinia).target).toBeNull()
        expect(events).toEqual([])
        expect(useSnackbarStore(pinia).message).toBe(previousMessage)
      },
    )

    it('中止の確認は指定文と赤い中止する・戻るで、戻れば送らない', async () => {
      const { wrapper } = await openAction('call-off')
      const dialog = wrapper
        .findAllComponents(ConfirmDialog)
        .find((item) => item.props('modelValue'))!
      expect(dialog.props()).toMatchObject({
        message:
          'このイベントを中止しますか？ 中止は取り消せません。参加者とキャンセル待ちの人に通知します',
        confirmLabel: '中止する',
        cancelLabel: '戻る',
        danger: true,
      })
      expect(body().get('[data-test="confirm"]').text()).toBe('中止する')
      expect(body().get('[data-test="cancel"]').text()).toBe('戻る')
      await click('[data-test="cancel"]')
      expect(eventsApi.cancelEvent).not.toHaveBeenCalled()
    })

    it('中止を2回押しても1回だけ送り、返事から URL と参加者を落として一覧へ知らせる', async () => {
      let finish!: (value: eventsApi.EventDetail) => void
      vi.mocked(eventsApi.cancelEvent).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      const { pinia, events, wrapper } = await openAction('call-off')
      const confirm = body().get('[data-test="confirm"]')
      await confirm.trigger('click')
      await confirm.trigger('click')
      await flushPromises()
      expect(eventsApi.cancelEvent).toHaveBeenCalledExactlyOnceWith(1)
      const canceled = eventDetail({
        status: 'canceled',
        myRole: 'host',
        onlineUrl: 'https://secret.example/host',
        participantsPreview: [post().author],
      })
      finish(canceled)
      await flushPromises()
      expect(useSnackbarStore(pinia).message).toBe('イベントを中止しました')
      expect(events).toEqual([
        {
          type: 'updated',
          post: { ...target(), event: { ...eventSummary(), status: 'canceled', myRole: 'host' } },
        },
      ])
      if (events[0]?.type !== 'updated') throw new Error('updated が必要')
      expect(events[0].post.event).not.toHaveProperty('onlineUrl')
      expect(events[0].post.event).not.toHaveProperty('participantsPreview')
      await wrapper.setProps({ post: events[0].post })
      expect(wrapper.get('[data-test="event-status"]').text()).toBe('中止')
      expect(wrapper.html()).not.toContain(canceled.onlineUrl)
    })

    const failures = [
      [409, 'EVENT_CANCELED', 'このイベントは中止されました', true, false],
      [409, 'EVENT_ENDED', '終了したイベントは中止できません', true, false],
      [
        409,
        'USER_CHANGED',
        '別のアカウントに切り替わっています。ページを読み込み直してください',
        false,
        false,
      ],
      [404, 'POST_NOT_FOUND', 'この投稿は見つかりません', false, true],
      [500, 'INTERNAL_ERROR', '保存に失敗しました。時間をおいて再度お試しください', true, false],
      [null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE, true, false],
    ] as const
    it.each(
      failures.flatMap(([status, code, message, stale, deleted]) =>
        [false, true].map((detailed) => ({ status, code, message, stale, deleted, detailed })),
      ),
    )(
      '中止失敗 $code / 詳細=$detailed の文言と読み直し',
      async ({ status, code, message, stale, deleted, detailed }) => {
        vi.mocked(eventsApi.cancelEvent).mockRejectedValue(
          new ApiError(status, code, status === 500 ? 'サーバーの失敗' : message),
        )
        const { wrapper, pinia, events } = await openAction('call-off', detailed)
        await click('[data-test="confirm"]')
        expect(useSnackbarStore(pinia).message).toBe(message)
        expect(wrapper.emitted('event-stale') ?? []).toHaveLength(detailed && stale ? 1 : 0)
        expect(events).toEqual(deleted ? [{ type: 'deleted', id: 1 }] : [])
      },
    )

    it.each(['open', 'full', 'closed', 'ongoing', 'ended', 'canceled'] as const)(
      '削除確認：%s',
      async (status) => {
        await mountPart(PostCard, {
          post: post({ type: 'event', event: eventSummary({ status }) }),
        })
        await click('[data-test="menu"]')
        await click('[data-test="delete"]')
        expect(body().text()).toContain(
          ['ended', 'canceled'].includes(status)
            ? 'この投稿を削除しますか？ コメントといいねも消えます'
            : 'この投稿を削除しますか？ コメントといいね、参加の申し込みも消えます。参加者とキャンセル待ちの人には、中止として通知します',
        )
        expect(body().text().includes('通知します')).toBe(!['ended', 'canceled'].includes(status))
      },
    )

    it('中止の確認を閉じるとメニューへフォーカスを戻す', async () => {
      const { wrapper } = await openAction('call-off')
      await click('[data-test="cancel"]')
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(wrapper.get('[data-test="menu"]').element),
      )
    })

    it('中止の送信中にほかへフォーカスを移したら完了後も動かさない', async () => {
      let finish!: (value: eventsApi.EventDetail) => void
      vi.mocked(eventsApi.cancelEvent).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      await openAction('call-off')
      await click('[data-test="confirm"]')
      const elsewhere = document.createElement('button')
      document.body.append(elsewhere)
      elsewhere.focus()
      finish(eventDetail({ status: 'canceled' }))
      await flushPromises()
      expect(document.activeElement).toBe(elsewhere)
    })
  })

  const path = (mounted: Awaited<ReturnType<typeof mountPart>>) =>
    mounted.router.currentRoute.value.path

  it('名前・ユーザー名・相対の日時・本文・付けた本を出す', async () => {
    const { wrapper } = await mountPart(PostCard, { post: post({ book }) })

    for (const part of ['たろう', '@taro', '3分前', '『星を継ぐもの』読了', 'J・P・ホーガン']) {
      expect(wrapper.text()).toContain(part)
    }
    expect(wrapper.text()).not.toContain('編集済み')
    const time = wrapper.get('a[title]')
    expect(time.attributes('title')).toBe('2026年12月27日 11:00')
    expect(time.attributes('href')).toBe('/posts/1')
    expect(wrapper.get(`a[href="/books/${book.id}"]`).text()).toContain('星を継ぐもの')
    expect(wrapper.find('img').exists()).toBe(false) // 表紙の画像は出さない（N-25）
  })

  it.each([
    { mode: '一覧', detail: false },
    { mode: '詳細', detail: true },
  ])('B-01：$mode の @taro はプロフィールへのリンク', async ({ detail }) => {
    const { wrapper, router } = await mountPart(PostCard, { post: post(), detail })

    const username = wrapper.find('a[data-test="author-username"][href="/users/taro"]')
    expect(username.exists()).toBe(true)
    expect(username.text()).toBe('@taro')
    await username.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/users/taro'))
  })

  it('直した投稿には「編集済み」', async () => {
    const { wrapper } = await mountPart(PostCard, {
      post: post({ editedAt: '2026-12-27T02:01:00.000000Z' }),
    })

    expect(wrapper.text()).toContain('編集済み')
  })

  describe('本文のハッシュタグ', () => {
    it('改行と空白は本文のまま、ハッシュタグだけがリンクになる', async () => {
      const content = '読了\n\n  #読書会　と #SF です '
      const { wrapper } = await mountPart(PostCard, { post: post({ content }) })

      const body = wrapper.get('[data-test="content"]')
      expect(body.element.textContent).toBe(content)
      expect(body.findAll('a').map((link) => link.text())).toEqual(['#読書会', '#SF'])
    })

    it('ハッシュタグを押すと一覧へ移り、詳細へは移らない', async () => {
      const mounted = await mountPart(PostCard, { post: post({ content: '#読書会' }) })

      await mounted.wrapper.get('[data-test="content"] a').trigger('click')

      await vi.waitFor(() => expect(path(mounted)).toBe('/hashtags/%E8%AA%AD%E6%9B%B8%E4%BC%9A'))
    })
  })

  describe('カードを押す', () => {
    it('本文を押すと詳細へ移る', async () => {
      const mounted = await mountPart(PostCard, { post: post() })

      await mounted.wrapper.get('[data-test="content"]').trigger('click')
      await vi.waitFor(() => expect(path(mounted)).toBe('/posts/1'))
    })

    const videoPost = () =>
      post({
        media: [
          { type: 'video', key: 'posts/2026/12/a.mp4', url: 'https://s3.example/posts/a.mp4' },
        ],
      })

    it('動画（再生などのボタン）を押しても移らない', async () => {
      const mounted = await mountPart(PostCard, { post: videoPost() })
      // 移る先の画面は遅れて読み込まれるので、行き先ではなく、移ろうとしたかを見る
      const push = vi.spyOn(mounted.router, 'push')

      await mounted.wrapper.get('video').trigger('click')
      await flushPromises()

      expect(push).not.toHaveBeenCalled()
      expect(path(mounted)).toBe('/search')
    })

    it('動画の投稿でも、本文を押すと詳細へ移る', async () => {
      const mounted = await mountPart(PostCard, { post: videoPost() })

      await mounted.wrapper.get('[data-test="content"]').trigger('click')
      await vi.waitFor(() => expect(path(mounted)).toBe('/posts/1'))
    })

    it('名前を押したときは、詳細ではなくプロフィールへ', async () => {
      const mounted = await mountPart(PostCard, { post: post() })

      await mounted.wrapper.get('[data-test="author"]').trigger('click')
      await vi.waitFor(() => expect(path(mounted)).toBe('/users/taro'))
    })

    it.each([
      ['ハート', '[data-test="like"]'],
      ['いいねの数', '[data-test="like-count"]'],
    ])('%sを押しても移らない', async (_name, selector) => {
      vi.mocked(likeApi.unlikePost).mockResolvedValue({ liked: false, likeCount: 1 })
      vi.mocked(likeApi.fetchPostLikes).mockResolvedValue({ items: [], nextCursor: null })
      const mounted = await mountPart(PostCard, { post: post({ liked: true, likeCount: 2 }) })

      await mounted.wrapper.get(selector).trigger('click')
      await flushPromises()

      expect(path(mounted)).toBe('/search')
    })

    it('「…」を押しても移らない', async () => {
      const mounted = await mountPart(PostCard, { post: post() })

      await mounted.wrapper.get('[data-test="menu"]').trigger('click')
      await flushPromises()

      expect(path(mounted)).toBe('/search')
    })

    it('文字を選んでいる間は移らない', async () => {
      vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => '読了' } as Selection)
      const mounted = await mountPart(PostCard, { post: post() })

      await mounted.wrapper.get('[data-test="content"]').trigger('click')
      await flushPromises()

      expect(path(mounted)).toBe('/search')
    })

    it('詳細の画面では移らず、正確な日時を出す', async () => {
      const mounted = await mountPart(PostCard, { post: post(), detail: true })

      await mounted.wrapper.get('[data-test="content"]').trigger('click')
      await flushPromises()

      expect(path(mounted)).toBe('/search')
      expect(mounted.wrapper.text()).toContain('2026年12月27日 11:00')
      expect(mounted.wrapper.text()).not.toContain('3分前')
    })
  })

  describe('「…」のメニュー', () => {
    it.each([
      ['自分の投稿', { mine: true, canDelete: true }, ['編集', '削除']],
      ['消せるだけの投稿', { mine: false, canDelete: true }, ['削除']],
    ])('%sは %j', async (_name, values, labels) => {
      await mountPart(PostCard, { post: post(values) })

      await click('[data-test="menu"]')

      const found = ['編集', '削除'].filter((label) =>
        body()
          .findAll('.v-list-item')
          .some((item) => item.text() === label),
      )
      expect(found).toEqual(labels)
    })

    it('他人の投稿には「…」を出さない', async () => {
      const { wrapper } = await mountPart(PostCard, {
        post: post({ mine: false, canDelete: false }),
      })

      expect(wrapper.find('[data-test="menu"]').exists()).toBe(false)
    })

    it('「編集」で、今の内容の入力を開く', async () => {
      const target = post()
      const { pinia } = await mountPart(PostCard, { post: target })

      await click('[data-test="menu"]')
      await click('[data-test="edit"]')

      expect(useComposerStore(pinia).target).toEqual({ mode: 'edit', post: target })
    })
  })

  describe('削除', () => {
    async function openConfirm() {
      const mounted = await mountPart(PostCard, { post: post({ id: 5 }) })
      await click('[data-test="menu"]')
      await click('[data-test="delete"]')
      return mounted
    }

    it('確かめてから消し、知らせて「投稿を削除しました」', async () => {
      const collected = collectPostEvents()
      scope = collected.scope
      const { pinia } = await openConfirm()
      expect(body().text()).toContain('この投稿を削除しますか？ コメントといいねも消えます')
      expect(postsApi.deletePost).not.toHaveBeenCalled()

      await click('[data-test="confirm"]')

      expect(postsApi.deletePost).toHaveBeenCalledWith(5)
      expect(collected.events).toEqual([{ type: 'deleted', id: 5 }])
      expect(useSnackbarStore(pinia).message).toBe('投稿を削除しました')
    })

    it('サーバーの失敗は文言を出し、知らせない', async () => {
      vi.mocked(postsApi.deletePost).mockRejectedValue(
        new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
      )
      const collected = collectPostEvents()
      scope = collected.scope
      const { pinia } = await openConfirm()

      await click('[data-test="confirm"]')

      expect(useSnackbarStore(pinia).message).toBe(
        '削除に失敗しました。時間をおいて再度お試しください',
      )
      expect(collected.events).toEqual([])
    })

    // 別のタブなどで消されていた投稿。残しておくと、消せないカードが一覧に残る
    it('もう消えている投稿は文言を出し、消えたことを知らせる', async () => {
      vi.mocked(postsApi.deletePost).mockRejectedValue(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )
      const collected = collectPostEvents()
      scope = collected.scope
      const { pinia } = await openConfirm()

      await click('[data-test="confirm"]')

      expect(useSnackbarStore(pinia).message).toBe('この投稿は見つかりません')
      expect(collected.events).toEqual([{ type: 'deleted', id: 5 }])
    })
  })

  describe('コメントの吹き出し', () => {
    const bubble = () => body().get('[data-test="comment-count"]')

    it('0 でも数を出し、一覧では詳細へのリンク', async () => {
      const mounted = await mountPart(PostCard, { post: post() })

      expect(bubble().text()).toBe('0')
      expect(bubble().attributes('aria-label')).toBe('コメント 0 件')
      expect(bubble().element.tagName).toBe('A')
      expect(bubble().attributes('href')).toBe('/posts/1')

      await mounted.wrapper.get('[data-test="comment-count"]').trigger('click', { button: 0 })
      await vi.waitFor(() => expect(path(mounted)).toBe('/posts/1'))
    })

    it('詳細では移らないボタンで、押したことを知らせる', async () => {
      const mounted = await mountPart(PostCard, { post: post({ commentCount: 2 }), detail: true })

      expect(bubble().text()).toBe('2')
      expect(bubble().attributes('aria-label')).toBe('コメント 2 件')
      expect(bubble().element.tagName).toBe('BUTTON')
      await click('[data-test="comment-count"]')

      expect(mounted.wrapper.emitted('comment')).toHaveLength(1)
    })
  })
})
