import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TimelineItem } from '@/features/timeline/timelineApi'
import type { CursorPage } from '@/shared/useCursorList'
import { ApiError } from '@/shared/api/errors'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { click, mountScreen } from '../../../shared/__tests__/mountScreen'
import { emitPostEvent } from '../postEvents'
import type { Post } from '../postsApi'
import { post } from './fixtures'
import { expectReposts, mockRepostRequests } from './repostHelpers'

// タイムラインとプロフィールで、同じ一覧の契約を画面から確認する。
export function repostRowCases({
  mount,
  setPage,
  readCount,
  row,
}: {
  mount: () => ReturnType<typeof mountScreen>
  setPage: (page: CursorPage<TimelineItem>) => void
  readCount: () => number
  row: (target: Post, id: number) => TimelineItem
}) {
  const target = () => post({ id: 7, content: '元の本文', repostCount: 2 })
  const labels = (wrapper: Awaited<ReturnType<typeof mountScreen>>['wrapper']) =>
    wrapper.findAll('article').map((card) => ({
      content: card.get('[data-test="content"]').text(),
      by: card.find('[data-test="reposted-by"]').exists()
        ? card.get('[data-test="reposted-by"]').text()
        : '',
    }))
  let requests: ReturnType<typeof mockRepostRequests>
  beforeEach(() => {
    requests = mockRepostRequests()
    setPage({
      items: [{ kind: 'post', post: target() }, row(target(), 2), row(target(), 3)],
      nextCursor: null,
      headCursor: 'head',
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('元の投稿と2人のリポストが3行並び、更新してもkeyの警告がない', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { wrapper } = await mount()
    expect(wrapper.findAll('article')).toHaveLength(3)
    expect(wrapper.findAll('[data-test="reposted-by"]').map((link) => link.text())).toEqual([
      '読者2さんがリポスト',
      '読者3さんがリポスト',
    ])
    emitPostEvent({ type: 'updated', post: target() })
    await flushPromises()
    expect(
      warn.mock.calls.filter((call) => call.some((value) => /duplicate.*key/i.test(String(value)))),
    ).toEqual([])
  })

  it('1行で押すと同じ投稿の全行の色と数がそろい、元の投稿のidへ送る', async () => {
    const { wrapper } = await mount()
    await wrapper.findAll('article')[1]!.get('[data-test="repost"]').trigger('click')
    await flushPromises()
    expectReposts(wrapper, 3, true, 3)
    expect(requests.put).toHaveBeenCalledExactlyOnceWith('/posts/7/repost')
  })

  it('updatedは全部の本文を替え、リポストした人と順番を残す', async () => {
    const { wrapper } = await mount()
    const people = wrapper
      .findAll('[data-test="reposted-by"]')
      .map((link) => ({ text: link.text(), href: link.attributes('href') }))
    emitPostEvent({ type: 'updated', post: post({ ...target(), content: '直した本文' }) })
    await flushPromises()
    expect(wrapper.findAll('[data-test="content"]').map((content) => content.text())).toEqual([
      '直した本文',
      '直した本文',
      '直した本文',
    ])
    expect(
      wrapper
        .findAll('[data-test="reposted-by"]')
        .map((link) => ({ text: link.text(), href: link.attributes('href') })),
    ).toEqual(people)
    expect(people).toHaveLength(2)
  })

  it.each(['deleted', '404'] as const)('%sでは同じ投稿を全部外し、別の投稿を残す', async (kind) => {
    setPage({
      items: [
        { kind: 'post', post: target() },
        row(target(), 2),
        row(target(), 3),
        { kind: 'post', post: post({ id: 8, content: '別の投稿' }) },
      ],
      nextCursor: null,
    })
    const { wrapper } = await mount()
    if (kind === 'deleted') emitPostEvent({ type: 'deleted', id: 7 })
    else {
      requests.put.mockRejectedValueOnce(
        new ApiError(404, 'POST_NOT_FOUND', 'この投稿は見つかりません'),
      )
      await wrapper.findAll('article')[1]!.get('[data-test="repost"]').trigger('click')
    }
    await flushPromises()
    expect(wrapper.findAll('[data-test="content"]').map((content) => content.text())).toEqual([
      '別の投稿',
    ])
    expect(wrapper.find('[data-test="reposted-by"]').exists()).toBe(false)
  })

  it('createdは元の投稿だけ先頭へ置き直し、同じ投稿のリポスト2行を残す', async () => {
    const { wrapper } = await mount()
    emitPostEvent({ type: 'created', post: target() })
    emitPostEvent({ type: 'created', post: target() })
    await flushPromises()
    expect(labels(wrapper)).toEqual([
      { content: '元の本文', by: '' },
      { content: '元の本文', by: '読者2さんがリポスト' },
      { content: '元の本文', by: '読者3さんがリポスト' },
    ])
  })

  it('リポストと取り消しで行の数・順を変えず、一覧を読み直さない', async () => {
    const { wrapper } = await mount()
    const before = labels(wrapper)
    const calls = readCount()
    await click('[data-test="repost"]')
    expectReposts(wrapper, 3, true, 3)
    expect(labels(wrapper)).toEqual(before)
    await click('[data-test="repost"]')
    expectReposts(wrapper, 2, false, 3)
    expect(labels(wrapper)).toEqual(before)
    expect(readCount()).toBe(calls)
    expect(requests.put).toHaveBeenCalledTimes(1)
    expect(requests.remove).toHaveBeenCalledTimes(1)
  })

  it('続きを足しても、元の投稿と各人のリポストをまとめず順番どおり並べる', async () => {
    setPage({ items: [{ kind: 'post', post: target() }, row(target(), 2)], nextCursor: 'next' })
    const { wrapper } = await mount()
    setPage({
      items: [row(target(), 3), { kind: 'post', post: post({ id: 8, content: '次の投稿' }) }],
      nextCursor: null,
    })
    wrapper.getComponent(InfiniteScroll).vm.$emit('load')
    await flushPromises()
    expect(labels(wrapper)).toEqual([
      { content: '元の本文', by: '' },
      { content: '元の本文', by: '読者2さんがリポスト' },
      { content: '元の本文', by: '読者3さんがリポスト' },
      { content: '次の投稿', by: '' },
    ])
    expect(readCount()).toBe(2)
  })

  it('日時と本文は元の投稿のもので、リポスト日時を画面に出さない', async () => {
    const { wrapper } = await mount()
    expect(wrapper.findAll('[data-test="content"]').map((content) => content.text())).toEqual([
      '元の本文',
      '元の本文',
      '元の本文',
    ])
    const times = wrapper.findAll('article').map((card) => card.get('time').attributes('datetime'))
    expect(times).toEqual([target().createdAt, target().createdAt, target().createdAt])
    expect(wrapper.find('time[datetime="2026-12-30T20:00:00Z"]').exists()).toBe(false)
  })
}
