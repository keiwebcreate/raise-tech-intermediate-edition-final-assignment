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

vi.mock('@/features/likes/likeApi')
vi.mock('@/features/posts/postsApi')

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

    it('自分のイベントでは編集を出さず、削除を出す', async () => {
      await mountPart(PostCard, { post: post({ type: 'event', event: eventSummary() }) })
      await click('[data-test="menu"]')
      expect(body().find('[data-test="edit"]').exists()).toBe(false)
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
