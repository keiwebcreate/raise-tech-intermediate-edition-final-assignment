import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

vi.mock('@/features/groups/groupsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/groups/groupsApi')>()),
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))

import * as commentsApi from '@/features/comments/commentsApi'
import CommentSection from '@/features/comments/CommentSection.vue'
import { comment, myComment } from '@/features/comments/__tests__/fixtures'
import * as likeApi from '@/features/likes/likeApi'
import { emitPostEvent } from '@/features/posts/postEvents'
import * as followApi from '@/features/follows/followApi'
import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { user } from '../../follows/__tests__/fixtures'
import { post, postDetail } from './fixtures'
import PostCard from '@/features/posts/PostCard.vue'
import { eventDetail, eventSummary } from '../../events/__tests__/fixtures'
import type { EventDetail } from '../../events/eventsApi'
import { useFollowStore } from '@/features/follows/followStore'
import { usePostLikeStore } from '@/features/likes/postLikeStore'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { mockRepostRequests, expectReposts } from './repostHelpers'
import {
  articleCard,
  articleDetail,
  articlePost,
  articlePostDetail,
} from '../../articles/__tests__/fixtures'
import { deferred } from '../../events/__tests__/myEventsFixtures'
import { checkArticleRenderErrors } from '../../articles/__tests__/renderErrors'

vi.mock('@/features/comments/commentsApi')
vi.mock('@/features/follows/followApi')
vi.mock('@/features/likes/likeApi')
vi.mock('@/features/posts/postsApi')

describe('PostPage（S-04）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(fetchPostableGroups).mockResolvedValue([])
    stubBrowserForVuetify()
    vi.mocked(postsApi.fetchPost).mockImplementation(async (id) =>
      postDetail({ id, content: `投稿${id}` }),
    )
    vi.mocked(commentsApi.fetchComments).mockResolvedValue({ items: [], nextCursor: null })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('記事の全文', () => {
    checkArticleRenderErrors()
    it('取得した記事の題名と全文を出す', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(articlePostDetail())
      const { wrapper } = await mountScreen('/posts/1')
      expect(wrapper.get('h2[data-test="article-title"]').text()).toBe(articleCard().title)
      expect(wrapper.get('[data-test="article-body"]').text()).toContain('高校生のときに読んだ本。')
    })

    it('updated で題名を替えて全文を保ち、読み直しで全文も替える', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(articlePostDetail())
      const { wrapper } = await mountScreen('/posts/1')
      const pending = deferred<postsApi.PostDetail>()
      vi.mocked(postsApi.fetchPost).mockReturnValueOnce(pending.promise)
      emitPostEvent({
        type: 'updated',
        post: articlePost({ article: articleCard({ title: '新しい題名' }) }),
      })
      await flushPromises()
      expect(wrapper.get('[data-test="article-title"]').text()).toBe('新しい題名')
      expect(wrapper.get('[data-test="article-body"]').text()).toContain('高校生のときに読んだ本。')
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      pending.resolve(
        articlePostDetail({
          article: articleDetail({
            title: '新しい題名',
            blocks: [{ type: 'paragraph', text: '新しい全文' }],
          }),
        }),
      )
      await flushPromises()
      expect(wrapper.get('[data-test="article-body"]').text()).toBe('新しい全文')
      expect(wrapper.text()).not.toContain('高校生のときに読んだ本。')
    })

    it('updated 後の読み直し失敗でも題名と全文・コメントを残す', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(articlePostDetail())
      vi.mocked(commentsApi.fetchComments).mockResolvedValueOnce({
        items: [comment({ content: '残るコメント' })],
        nextCursor: null,
      })
      const { wrapper } = await mountScreen('/posts/1')
      vi.mocked(postsApi.fetchPost).mockRejectedValueOnce(
        new ApiError(500, 'INTERNAL_ERROR', '失敗'),
      )
      emitPostEvent({
        type: 'updated',
        post: articlePost({ article: articleCard({ title: '直した題名' }) }),
      })
      await flushPromises()
      expect(wrapper.get('[data-test="article-title"]').text()).toBe('直した題名')
      expect(wrapper.get('[data-test="article-body"]').text()).toContain('高校生のときに読んだ本。')
      expect(wrapper.text()).toContain('残るコメント')
      expect(wrapper.text()).not.toContain('読み込みに失敗しました')
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })
  })

  describe('読み直しが 404', () => {
    checkArticleRenderErrors()
    const gone = () => new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません')
    it.each(['updated', 'event-stale', 'comments'] as const)(
      '%s で題名と全文を消して見つかりませんにする',
      async (source) => {
        const original =
          source === 'event-stale'
            ? postDetail({
                type: 'event',
                content: 'イベントの全文',
                event: eventDetail({ title: '消える題名' }),
              })
            : articlePostDetail({
                article: articleDetail({
                  title: '消える題名',
                  blocks: [{ type: 'paragraph', text: '消える全文' }],
                }),
              })
        vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(original)
        vi.mocked(commentsApi.fetchComments).mockResolvedValueOnce({
          items: [comment()],
          nextCursor: 'next',
        })
        const { wrapper } = await mountScreen('/posts/1')
        expect(wrapper.text()).toContain('消える題名')
        if (source === 'comments') {
          vi.mocked(commentsApi.fetchComments).mockRejectedValueOnce(gone())
          await click('[data-test="more-comments"]')
        } else {
          vi.mocked(postsApi.fetchPost).mockRejectedValueOnce(gone())
          if (source === 'updated')
            emitPostEvent({
              type: 'updated',
              post: articlePost({ article: articleCard({ title: '消える題名' }) }),
            })
          else wrapper.getComponent(PostCard).vm.$emit('event-stale')
        }
        await flushPromises()
        expect(wrapper.text()).toContain('この投稿は見つかりません')
        expect(wrapper.text()).not.toContain('消える題名')
        expect(wrapper.text()).not.toContain(
          source === 'event-stale' ? 'イベントの全文' : '消える全文',
        )
        expect(wrapper.findComponent(PostCard).exists()).toBe(false)
        expect(wrapper.findComponent(CommentSection).exists()).toBe(false)
      },
    )
    it.each(['updated', 'event-stale', 'comments'] as const)(
      '%s の古い404は別の投稿を消さない',
      async (source) => {
        vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(articlePostDetail())
        vi.mocked(commentsApi.fetchComments).mockResolvedValueOnce({
          items: [comment()],
          nextCursor: 'next',
        })
        const { wrapper, router } = await mountScreen('/posts/1')
        const pending = deferred<postsApi.PostDetail>()
        const lateComments = deferred<Awaited<ReturnType<typeof commentsApi.fetchComments>>>()
        const oldComments = wrapper.getComponent(CommentSection)
        // 遅れて配送される親への知らせも再現する。アンマウント後の $emit は Vue が捨てるので、
        // 描いたときに渡されたコールバックを覚える（部品の入力状態は読まない）。
        const oldMissing = oldComments.vm.$.vnode.props?.onMissing as (() => void) | undefined
        if (source === 'comments') {
          vi.mocked(commentsApi.fetchComments).mockReturnValueOnce(lateComments.promise)
          await click('[data-test="more-comments"]')
        } else {
          vi.mocked(postsApi.fetchPost).mockReturnValueOnce(pending.promise)
          if (source === 'updated') emitPostEvent({ type: 'updated', post: articlePost() })
          else wrapper.getComponent(PostCard).vm.$emit('event-stale')
        }
        await flushPromises()
        await router.push('/posts/2')
        await flushPromises()
        expect(wrapper.text()).toContain('投稿2')
        if (source === 'comments') {
          lateComments.reject(gone())
          oldMissing?.()
        } else pending.reject(gone())
        await flushPromises()
        expect(wrapper.text()).toContain('投稿2')
        expect(wrapper.text()).not.toContain('この投稿は見つかりません')
      },
    )
  })

  describe('リポストのボタン', () => {
    let requests: ReturnType<typeof mockRepostRequests>
    beforeEach(() => {
      requests = mockRepostRequests()
    })
    afterEach(() => vi.restoreAllMocks())
    it('詳細を読み直した値で、覚えていた色と数を上書きする', async () => {
      vi.mocked(postsApi.fetchPost).mockImplementation(async (id) =>
        postDetail({ id, repostCount: 2 }),
      )
      const { wrapper, router } = await mountScreen('/posts/1')
      await click('[data-test="repost"]')
      expectReposts(wrapper, 3, true)
      vi.mocked(postsApi.fetchPost).mockImplementation(async (id) =>
        postDetail({ id, repostCount: 8 }),
      )
      await router.push('/posts/2')
      await flushPromises()
      await router.push('/posts/1')
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenLastCalledWith(1)
      expectReposts(wrapper, 8, false)
    })
    it('リポストで404ならひとつ前の画面へ戻る', async () => {
      requests.put.mockRejectedValueOnce(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )
      const { router } = await mountScreen('/posts/1')
      await router.push('/posts/2')
      await flushPromises()
      router.options.history.state.back = '/posts/1'
      await click('[data-test="repost"]')
      await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/posts/1'))
    })
    it('詳細にはリポストした人の行を出さない', async () => {
      const { wrapper } = await mountScreen('/posts/1')
      expect(wrapper.find('[data-test="reposted-by"]').exists()).toBe(false)
      expect(wrapper.find('[data-test="repost"]').exists()).toBe(true)
    })
  })

  describe('イベントの反映（#83）', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))
      vi.mocked(postsApi.fetchPost).mockResolvedValue(
        postDetail({
          type: 'event',
          event: eventDetail(),
          commentCount: 4,
          likeCount: 3,
          liked: true,
        }),
      )
      vi.mocked(commentsApi.fetchComments).mockResolvedValue({
        items: [comment({ content: '残るコメント' })],
        nextCursor: null,
      })
    })
    afterEach(() => vi.useRealTimers())

    it('参加の返事を受けたら URL が出て、取り消しの返事で画面から消える', async () => {
      const { wrapper } = await mountScreen('/posts/1')
      const card = wrapper.getComponent(PostCard)
      const onlineUrl = 'https://secret.example/reading'
      card.vm.$emit('event-change', eventDetail({ myRole: 'participating', onlineUrl }))
      await flushPromises()
      expect(wrapper.get('[data-test="event-url"]').text()).toContain(onlineUrl)
      card.vm.$emit('event-change', eventDetail())
      await flushPromises()
      expect(wrapper.html()).not.toContain(onlineUrl)
      expect(wrapper.find('[data-test="event-url"]').exists()).toBe(false)
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(1)
    })

    it('満席の表示から参加になった返事も反映し、人数・いいね・コメントは残る', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(
        postDetail({
          type: 'event',
          event: eventDetail({ status: 'full', participantCount: 6 }),
          commentCount: 4,
          likeCount: 3,
          liked: true,
        }),
      )
      const { wrapper } = await mountScreen('/posts/1')
      const result = eventDetail({
        status: 'full',
        myRole: 'participating',
        participantCount: 6,
        onlineUrl: 'https://secret.example/a',
      })
      wrapper.getComponent(PostCard).vm.$emit('event-change', result)
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post')).toMatchObject({
        event: result,
        commentCount: 4,
        likeCount: 3,
        liked: true,
      })
      expect(wrapper.text()).toContain('参加予定')
      expect(wrapper.text()).toContain('残るコメント')
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })

    it('409 などの stale で、表示を消さず読み直し、フォローといいねも学び直す', async () => {
      const { wrapper, pinia } = await mountScreen('/posts/1')
      let finish!: (post: postsApi.PostDetail) => void
      vi.mocked(postsApi.fetchPost).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      const followLearn = vi.spyOn(useFollowStore(pinia), 'learn')
      const likeLearn = vi.spyOn(usePostLikeStore(pinia), 'learn')
      wrapper.getComponent(PostCard).vm.$emit('event-stale')
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      expect(wrapper.findComponent(PostCard).exists()).toBe(true)
      expect(wrapper.text()).toContain('残るコメント')
      expect(wrapper.find('.v-skeleton-loader').exists()).toBe(false)
      const latest = postDetail({
        type: 'event',
        event: eventDetail({ status: 'closed' }),
        author: user({ following: true }),
        liked: false,
        likeCount: 8,
      })
      finish(latest)
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post')).toEqual(latest)
      expect(followLearn).toHaveBeenCalledWith([latest.author], expect.any(Number))
      expect(likeLearn).toHaveBeenCalledWith([latest], expect.any(Number))
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })

    it('読み直しに失敗しても、今の投稿・コメントを残し、何も知らせない', async () => {
      const { wrapper, pinia } = await mountScreen('/posts/1')
      const original = wrapper.getComponent(PostCard).props('post')
      const message = useSnackbarStore(pinia).message
      vi.mocked(postsApi.fetchPost).mockRejectedValueOnce(
        new ApiError(500, 'INTERNAL_ERROR', '失敗'),
      )
      wrapper.getComponent(PostCard).vm.$emit('event-stale')
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      expect(wrapper.getComponent(PostCard).props('post')).toEqual(original)
      expect(wrapper.text()).toContain('残るコメント')
      expect(wrapper.text()).not.toContain('読み込みに失敗しました')
      expect(useSnackbarStore(pinia).message).toBe(message)
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })

    it('イベント更新より前に始まった読み直しの古い返事を使わない', async () => {
      const { wrapper } = await mountScreen('/posts/1')
      let finish!: (post: postsApi.PostDetail) => void
      vi.mocked(postsApi.fetchPost).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      const card = wrapper.getComponent(PostCard)
      card.vm.$emit('event-stale')
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      const result = eventDetail({
        myRole: 'participating',
        onlineUrl: 'https://secret.example/new',
      })
      card.vm.$emit('event-change', result)
      await flushPromises()
      finish(postDetail({ type: 'event', event: eventDetail() }))
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post')).toHaveProperty('event', result)
    })

    it('読み直しを二度始めた場合、新しい返事を古い返事で上書きしない', async () => {
      const { wrapper } = await mountScreen('/posts/1')
      let old!: (post: postsApi.PostDetail) => void
      vi.mocked(postsApi.fetchPost)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            old = resolve
          }),
        )
        .mockResolvedValueOnce(postDetail({ type: 'event', event: eventDetail({ title: '最新' }) }))
      wrapper.getComponent(PostCard).vm.$emit('event-stale')
      await flushPromises()
      wrapper.getComponent(PostCard).vm.$emit('event-stale')
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(3)
      old(postDetail({ type: 'event', event: eventDetail({ title: '古い' }) }))
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post')).toHaveProperty('event.title', '最新')
    })

    it('別の投稿へ移ったら、前の投稿の読み直しの返事を使わない', async () => {
      const { wrapper, router } = await mountScreen('/posts/1')
      let finish!: (post: postsApi.PostDetail) => void
      vi.mocked(postsApi.fetchPost)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finish = resolve
          }),
        )
        .mockResolvedValueOnce(postDetail({ id: 2, content: '次の投稿' }))
      wrapper.getComponent(PostCard).vm.$emit('event-stale')
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      await router.push('/posts/2')
      await flushPromises()
      finish(
        postDetail({
          type: 'event',
          event: eventDetail({ onlineUrl: 'https://secret.example/old' }),
        }),
      )
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post').id).toBe(2)
      expect(wrapper.html()).not.toContain('https://secret.example/old')
    })

    it('別の投稿へ移ったら、前の投稿で始めた申し込みの返事を使わない', async () => {
      const { wrapper, router } = await mountScreen('/posts/1')
      const oldCard = wrapper.getComponent(PostCard)
      // 送信時のイベントリスナーを保持し、返事が遅れて届く状況を再現する。
      const listener = (oldCard.vm.$.vnode.props?.onEventChange ??
        oldCard.vm.$.vnode.props?.['onEvent-change']) as ((event: EventDetail) => void) | undefined
      expect(listener).toBeTypeOf('function')
      vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(
        postDetail({
          id: 2,
          content: '次の投稿',
          type: 'event',
          event: eventDetail({ title: '次のイベント' }),
        }),
      )
      await router.push('/posts/2')
      await flushPromises()
      listener!(eventDetail({ onlineUrl: 'https://secret.example/old' }))
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post')).toHaveProperty(
        'event.title',
        '次のイベント',
      )
      expect(wrapper.html()).not.toContain('https://secret.example/old')
    })

    it('updated の EventSummary が来ても、カード・参加者・コメントを残す', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(
        postDetail({ type: 'event', event: eventDetail({ participantsPreview: [post().author] }) }),
      )
      const { wrapper } = await mountScreen('/posts/1')
      vi.mocked(postsApi.fetchPost).mockReturnValueOnce(new Promise(() => {}))
      emitPostEvent({
        type: 'updated',
        post: post({ type: 'event', content: '更新された説明', event: eventSummary() }),
      })
      await flushPromises()
      expect(wrapper.text()).toContain('更新された説明')
      expect(wrapper.find('[data-test="event-card"]').exists()).toBe(true)
      expect(wrapper.find('[data-test="event-participants"]').exists()).toBe(true)
      expect(wrapper.getComponent(PostCard).props('post')).toHaveProperty(
        'event.participantsPreview',
        [post().author],
      )
      expect(wrapper.text()).toContain('残るコメント')
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
    })

    it('更新の直後は古い URL を消し、author と参加者を残して、読み直しで URL と参加者を替える', async () => {
      const original = postDetail({
        type: 'event',
        event: eventDetail({
          onlineUrl: 'https://secret.example/old',
          participantsPreview: [post().author],
        }),
      })
      vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(original)
      const { wrapper } = await mountScreen('/posts/1')
      let finish!: (value: postsApi.PostDetail) => void
      vi.mocked(postsApi.fetchPost).mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        }),
      )
      const cardElement = wrapper.getComponent(PostCard).element
      const summary = eventSummary({ capacity: 7, participantCount: 4, title: '変更後の題名' })
      emitPostEvent({
        type: 'updated',
        post: post({ type: 'event', content: '更新した説明', event: summary }),
      })
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      const interim = wrapper.getComponent(PostCard).props('post')
      expect(interim.author).toEqual(original.author)
      expect(interim.event).toEqual({ ...summary, participantsPreview: [post().author] })
      expect(interim.event).not.toHaveProperty('onlineUrl')
      expect(wrapper.html()).not.toContain('https://secret.example/old')
      expect(wrapper.text()).toContain('更新した説明')
      expect(wrapper.text()).toContain('残るコメント')
      expect(wrapper.find('.v-skeleton-loader').exists()).toBe(false)
      expect(wrapper.getComponent(PostCard).element).toBe(cardElement)
      const latest = postDetail({
        type: 'event',
        event: eventDetail({
          ...summary,
          onlineUrl: 'https://secret.example/new',
          participantsPreview: [user()],
        }),
      })
      finish(latest)
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post')).toEqual(latest)
      expect(wrapper.get('[data-test="event-url"]').text()).toContain('https://secret.example/new')
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })

    it('中止や会場への更新は、読み直し失敗でも古い URL を戻さず更新した表示を残す', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(
        postDetail({
          type: 'event',
          event: eventDetail({
            onlineUrl: 'https://secret.example/old',
            participantsPreview: [post().author],
          }),
        }),
      )
      const { wrapper } = await mountScreen('/posts/1')
      vi.mocked(postsApi.fetchPost).mockRejectedValueOnce(
        new ApiError(500, 'INTERNAL_ERROR', '失敗'),
      )
      const summary = eventSummary({
        status: 'canceled',
        locationType: 'venue',
        venue: '新しい会場',
      })
      emitPostEvent({
        type: 'updated',
        post: post({ type: 'event', content: '変更した説明', event: summary }),
      })
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      expect(wrapper.getComponent(PostCard).props('post').event).toEqual({
        ...summary,
        participantsPreview: [post().author],
      })
      expect(wrapper.html()).not.toContain('https://secret.example/old')
      expect(wrapper.text()).toContain('中止')
      expect(wrapper.text()).toContain('新しい会場')
      expect(wrapper.text()).toContain('変更した説明')
      expect(wrapper.text()).toContain('残るコメント')
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })

    it('更新後の読み直し中に別の投稿へ移ったら古い返事を使わない', async () => {
      const { wrapper, router } = await mountScreen('/posts/1')
      let finish!: (value: postsApi.PostDetail) => void
      vi.mocked(postsApi.fetchPost)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finish = resolve
          }),
        )
        .mockResolvedValueOnce(postDetail({ id: 2, content: '次の投稿' }))
      emitPostEvent({
        type: 'updated',
        post: post({ type: 'event', event: eventSummary({ title: '変更' }) }),
      })
      await flushPromises()
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(2)
      await router.push('/posts/2')
      await flushPromises()
      finish(
        postDetail({
          type: 'event',
          event: eventDetail({ onlineUrl: 'https://secret.example/old' }),
        }),
      )
      await flushPromises()
      expect(wrapper.getComponent(PostCard).props('post').id).toBe(2)
      expect(wrapper.text()).toContain('次の投稿')
      expect(wrapper.html()).not.toContain('https://secret.example/old')
    })

    it('ふつうの投稿の updated では読み直さない', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValueOnce(postDetail())
      const { wrapper } = await mountScreen('/posts/1')
      emitPostEvent({ type: 'updated', post: post({ content: '通常の編集' }) })
      await flushPromises()
      expect(wrapper.text()).toContain('通常の編集')
      expect(postsApi.fetchPost).toHaveBeenCalledTimes(1)
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })
  })

  it('URL の番号の投稿を出し、別の番号に変わったら読み直す', async () => {
    const { wrapper, router } = await mountScreen('/posts/1')
    expect(postsApi.fetchPost).toHaveBeenCalledWith(1)
    expect(wrapper.text()).toContain('投稿1')

    await router.push('/posts/2')
    await flushPromises()

    expect(postsApi.fetchPost).toHaveBeenCalledWith(2)
    expect(wrapper.text()).toContain('投稿2')
    expect(wrapper.text()).not.toContain('投稿1')
  })

  it('ない投稿は「この投稿は見つかりません」', async () => {
    vi.mocked(postsApi.fetchPost).mockRejectedValue(
      new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
    )

    const { wrapper } = await mountScreen('/posts/99')

    expect(wrapper.text()).toContain('この投稿は見つかりません')
  })

  it('ほかの失敗は「読み込みに失敗しました」で、もう一度読める', async () => {
    vi.mocked(postsApi.fetchPost)
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
      .mockResolvedValue(postDetail({ content: '読めた' }))

    const { wrapper } = await mountScreen('/posts/1')
    expect(wrapper.text()).toContain('読み込みに失敗しました')
    await click('[data-test="reload"]')

    expect(wrapper.text()).toContain('読めた')
  })

  it('直したという知らせで、表示を替える', async () => {
    const { wrapper } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'updated', post: post({ content: '直した' }) })
    await flushPromises()

    expect(wrapper.text()).toContain('直した')
  })

  it('消したら、ひとつ前の画面がなければホームへ', async () => {
    const { router } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'deleted', id: 1 })

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  // 消えた投稿のボタンを続けて押しても、2つ前の画面まで戻らない（#143）
  it('同じ投稿の「消えた」が2回届いても戻るのは1回。別の投稿へ移ったあとは、また戻る', async () => {
    const { router } = await mountScreen('/posts/1')
    const back = vi.spyOn(router, 'back').mockImplementation(() => {})
    router.options.history.state.back = '/'

    emitPostEvent({ type: 'deleted', id: 1 })
    emitPostEvent({ type: 'deleted', id: 1 })
    await flushPromises()

    expect(back).toHaveBeenCalledTimes(1)

    await router.push('/posts/2')
    await flushPromises()
    router.options.history.state.back = '/posts/1'
    emitPostEvent({ type: 'deleted', id: 2 })
    emitPostEvent({ type: 'deleted', id: 2 })
    await flushPromises()

    expect(back).toHaveBeenCalledTimes(2)
  })

  it('ほかの投稿を消した知らせでは、動かない', async () => {
    const { router, wrapper } = await mountScreen('/posts/1')

    emitPostEvent({ type: 'deleted', id: 2 })
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/posts/1')
    expect(wrapper.text()).toContain('投稿1')
  })

  describe('投稿した人のフォロー', () => {
    const other = () =>
      postDetail({
        mine: false,
        canDelete: false,
        author: user({ id: 2, username: 'hanako', displayName: '花子' }),
      })

    beforeEach(() => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(other())
      vi.mocked(followApi.followUser).mockResolvedValue({ following: true, followerCount: 1 })
    })

    it('他の人の投稿には、ボタンを出す', async () => {
      await mountScreen('/posts/1')

      await click('button[aria-label="フォローする（@hanako）"]')

      expect(followApi.followUser).toHaveBeenCalledWith('hanako')
    })

    it('直したという知らせ（author にフォローの項目がない）でも、ボタンは残る', async () => {
      const { wrapper } = await mountScreen('/posts/1')

      emitPostEvent({
        type: 'updated',
        post: post({
          content: '直した',
          author: { id: 2, username: 'hanako', displayName: '花子', iconUrl: null },
        }),
      })
      await flushPromises()

      expect(wrapper.text()).toContain('直した')
      expect(wrapper.find('button[aria-label="フォローする（@hanako）"]').exists()).toBe(true)
    })

    it('自分の投稿には、ボタンを出さない', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(postDetail())

      const { wrapper } = await mountScreen('/posts/1')

      expect(wrapper.find('button[aria-label^="フォロー"]').exists()).toBe(false)
    })
  })

  it('読み直した投稿の値を、いいねの状態に使う', async () => {
    vi.mocked(postsApi.fetchPost).mockResolvedValue(postDetail({ liked: true, likeCount: 3 }))

    const { wrapper } = await mountScreen('/posts/1')

    expect(wrapper.get('[data-test="like"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-test="like-count"]').text()).toBe('3')
  })

  it('消されていた投稿のハートを押すと、ひとつ前の画面へ戻る', async () => {
    vi.mocked(likeApi.likePost).mockRejectedValue(
      new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
    )
    const { router } = await mountScreen('/posts/1')

    await click('[data-test="like"]')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
  })

  describe('コメント', () => {
    const count = () => body().get('[data-test="comment-count"]').text()
    const one = (content: string) => ({ items: [comment({ content })], nextCursor: null })

    it('投稿が読めてから、その投稿のコメントを出す', async () => {
      vi.mocked(commentsApi.fetchComments).mockResolvedValue(one('参加します'))

      const { wrapper } = await mountScreen('/posts/3')

      expect(commentsApi.fetchComments).toHaveBeenCalledWith(3, null)
      expect(wrapper.text()).toContain('参加します')
    })

    it('ない投稿では、コメントを読まない', async () => {
      vi.mocked(postsApi.fetchPost).mockRejectedValue(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )

      await mountScreen('/posts/99')

      expect(commentsApi.fetchComments).not.toHaveBeenCalled()
    })

    it('書くと投稿の数が増え、消すと減る', async () => {
      vi.mocked(postsApi.fetchPost).mockResolvedValue(postDetail({ commentCount: 4 }))
      vi.mocked(commentsApi.createComment).mockResolvedValue(myComment({ id: 9 }))
      vi.mocked(commentsApi.deleteComment).mockResolvedValue()
      await mountScreen('/posts/1')
      expect(count()).toBe('4')

      await body().get('textarea[name="content"]').setValue('本文')
      await body().get('form').trigger('submit')
      await flushPromises()
      expect(count()).toBe('5')

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')
      expect(count()).toBe('4')
    })

    it('数は 0 より小さくしない', async () => {
      vi.mocked(commentsApi.fetchComments).mockResolvedValue({
        items: [myComment()],
        nextCursor: null,
      })
      vi.mocked(commentsApi.deleteComment).mockResolvedValue()
      await mountScreen('/posts/1')

      await click('[data-test="delete-comment"]')
      await click('[data-test="confirm"]')

      expect(count()).toBe('0')
    })

    it('投稿を直しても、コメントの数と一覧は残る', async () => {
      vi.mocked(commentsApi.fetchComments).mockResolvedValue(one('残るコメント'))
      const { wrapper } = await mountScreen('/posts/1')

      emitPostEvent({ type: 'updated', post: post({ content: '直した', commentCount: 2 }) })
      await flushPromises()

      expect(count()).toBe('2')
      expect(wrapper.text()).toContain('残るコメント')
      expect(commentsApi.fetchComments).toHaveBeenCalledTimes(1)
    })

    it('別の投稿へ移ったら、前のコメントは残らない', async () => {
      vi.mocked(commentsApi.fetchComments).mockImplementation(async (postId) =>
        one(`投稿${postId}へのコメント`),
      )
      const { wrapper, router } = await mountScreen('/posts/1')

      await router.push('/posts/2')
      await flushPromises()

      expect(wrapper.text()).toContain('投稿2へのコメント')
      expect(wrapper.text()).not.toContain('投稿1へのコメント')
    })

    it('吹き出しを押すと、入力欄へカーソルが移る', async () => {
      await mountScreen('/posts/1')

      await click('[data-test="comment-count"]')

      expect(document.activeElement).toBe(body().get('textarea[name="content"]').element)
    })
  })
})
