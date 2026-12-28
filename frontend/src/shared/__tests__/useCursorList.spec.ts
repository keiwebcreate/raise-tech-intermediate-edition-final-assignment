import { describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/shared/api/errors'
import { useCursorList, type CursorPage } from '@/shared/useCursorList'

const page = (items: string[], nextCursor: string | null = null): CursorPage<string> => ({
  items,
  nextCursor,
})

type Fetch = (cursor: string | null) => Promise<CursorPage<string>>

// 返事を、好きな順で届ける
function deferred() {
  let resolve!: (value: CursorPage<string>) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<CursorPage<string>>((ok, ng) => {
    resolve = ok
    reject = ng
  })
  return { promise, resolve, reject }
}

describe('useCursorList', () => {
  it('keyOf がないと、同じ値も続きに足す（以前の動作）', async () => {
    const fetchPage = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(page(['a', 'b'], 'next'))
      .mockResolvedValueOnce(page(['b', 'a', 'c']))
    const list = useCursorList(fetchPage)
    await list.load()
    await list.loadMore()
    expect(list.items.value).toEqual(['a', 'b', 'b', 'a', 'c'])
    expect(list.hasMore.value).toBe(false)
  })

  it('keyOf で続きの重なりを除き、今ある値と並びを残す', async () => {
    const old = { id: 2, title: '表示中' }
    const first = { id: 1, title: '先頭' }
    const last = { id: 3, title: '続き' }
    const fetchPage = vi
      .fn<(cursor: string | null) => Promise<CursorPage<typeof old>>>()
      .mockResolvedValueOnce({ items: [first, old], nextCursor: 'next' })
      .mockResolvedValueOnce({ items: [{ id: 2, title: '重複' }, last], nextCursor: null })
    const list = useCursorList(fetchPage, (item: typeof old) => item.id)
    await list.load()
    await list.loadMore()
    expect(list.items.value).toEqual([first, old, last])
    expect(list.items.value[1]).toBe(old)
    expect(fetchPage.mock.calls).toEqual([[null], ['next']])
  })

  it('続きが全部重なっていても目印を進め、その次を読める', async () => {
    const fetchPage = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(page(['a'], 'one'))
      .mockResolvedValueOnce(page(['a'], 'two'))
      .mockResolvedValueOnce(page(['b']))
    const list = useCursorList(fetchPage, (item: string) => item)
    await list.load()
    await list.loadMore()
    expect(list.items.value).toEqual(['a'])
    expect(list.hasMore.value).toBe(true)
    await list.loadMore()
    expect(fetchPage.mock.calls).toEqual([[null], ['one'], ['two']])
    expect(list.items.value).toEqual(['a', 'b'])
    expect(list.hasMore.value).toBe(false)
  })

  it('keyOf があっても読み直しと reset では以前の key を持ち越さない', async () => {
    const fetchPage = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(page(['a'], 'one'))
      .mockResolvedValueOnce(page(['b'], 'two'))
      .mockResolvedValueOnce(page(['a']))
      .mockResolvedValueOnce(page(['b'], 'three'))
      .mockResolvedValueOnce(page(['a']))
    const list = useCursorList(fetchPage, (item: string) => item)
    await list.load()
    await list.load()
    await list.loadMore()
    expect(list.items.value).toEqual(['b', 'a'])
    list.reset()
    await list.load()
    await list.loadMore()
    expect(list.items.value).toEqual(['b', 'a'])
  })
  it('読み込んで、目印があるあいだ続きを足す', async () => {
    const fetchPage = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(page(['a'], 'next'))
      .mockResolvedValueOnce(page(['b']))
    const list = useCursorList<string>(fetchPage)
    expect(list.status.value).toBe('idle')

    await list.load()
    expect(list.status.value).toBe('ready')
    expect(list.hasMore.value).toBe(true)

    await list.loadMore()

    expect(fetchPage.mock.calls).toEqual([[null], ['next']])
    expect(list.items.value).toEqual(['a', 'b'])
    expect(list.hasMore.value).toBe(false)

    await list.loadMore()
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('最初の読み込みに失敗したら、failed と失敗の中身', async () => {
    const error = new ApiError(503, 'BOOK_SEARCH_UNAVAILABLE', '今は本を探せません')
    const list = useCursorList<string>(vi.fn<Fetch>().mockRejectedValue(error))

    await list.load()

    expect(list.status.value).toBe('failed')
    expect(list.error.value).toBe(error)
    expect(list.items.value).toEqual([])
  })

  it('続きの読み込みに失敗しても、出ている一覧は残し、もう一度読める', async () => {
    const fetchPage = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(page(['a'], 'next'))
      .mockRejectedValueOnce(new ApiError(null, 'NETWORK_ERROR', '通信に失敗しました'))
      .mockResolvedValueOnce(page(['b']))
    const list = useCursorList<string>(fetchPage)
    await list.load()

    await list.loadMore()

    expect(list.status.value).toBe('ready')
    expect(list.items.value).toEqual(['a'])
    expect(list.moreError.value?.message).toBe('通信に失敗しました')

    await list.loadMore()

    expect(list.items.value).toEqual(['a', 'b'])
    expect(list.moreError.value).toBeNull()
  })

  it('続きを読んでいるあいだは、2回読まない', async () => {
    const more = deferred()
    const fetchPage = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(page(['a'], 'next'))
      .mockReturnValueOnce(more.promise)
    const list = useCursorList<string>(fetchPage)
    await list.load()

    const first = list.loadMore()
    await list.loadMore()
    more.resolve(page(['b']))
    await first

    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(list.items.value).toEqual(['a', 'b'])
  })

  it('あとから始めた読み込みがあれば、古い返事は捨てる', async () => {
    const old = deferred()
    const oldMore = deferred()
    const fetchPage = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(page(['a'], 'next'))
      .mockReturnValueOnce(oldMore.promise)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(page(['new']))
    const list = useCursorList<string>(fetchPage)
    await list.load()
    const more = list.loadMore()
    const slow = list.load()

    await list.load()
    old.resolve(page(['old']))
    oldMore.reject(new ApiError(500, 'X', '失敗'))
    await Promise.all([more, slow])

    expect(list.items.value).toEqual(['new'])
    expect(list.status.value).toBe('ready')
    expect(list.loadingMore.value).toBe(false)
    expect(list.moreError.value).toBeNull()
  })

  it('reset で、何も読んでいない形に戻し、届く前の返事も捨てる', async () => {
    const slow = deferred()
    const list = useCursorList<string>(vi.fn<Fetch>().mockReturnValue(slow.promise))
    const loading = list.load()

    list.reset()
    slow.resolve(page(['a']))
    await loading

    expect(list.status.value).toBe('idle')
    expect(list.items.value).toEqual([])
  })

  describe('headCursor（タイムラインの一番上の位置）', () => {
    const headed = (items: string[], headCursor: string | null, nextCursor: string | null = null) =>
      ({ items, nextCursor, headCursor }) as CursorPage<string>

    it('最初の読み込みのときだけ覚え、続きの読み込みでは変えない', async () => {
      const fetchPage = vi
        .fn<Fetch>()
        .mockResolvedValueOnce(headed(['a'], 'head', 'next'))
        .mockResolvedValueOnce(headed(['b'], 'other'))
      const list = useCursorList<string>(fetchPage)
      expect(list.headCursor.value).toBeNull()

      await list.load()
      expect(list.headCursor.value).toBe('head')

      await list.loadMore()
      expect(list.headCursor.value).toBe('head')
    })

    it('読み直しを始めたら消し、古い返事では変えない', async () => {
      const old = deferred()
      const fetchPage = vi
        .fn<Fetch>()
        .mockResolvedValueOnce(headed(['a'], 'head'))
        .mockReturnValueOnce(old.promise)
        .mockResolvedValueOnce(headed(['new'], 'new-head'))
      const list = useCursorList<string>(fetchPage)
      await list.load()

      const slow = list.load()
      expect(list.headCursor.value).toBeNull()
      await list.load()
      old.resolve(headed(['old'], 'old-head'))
      await slow

      expect(list.headCursor.value).toBe('new-head')
    })

    it('返事に headCursor がない一覧では null のまま', async () => {
      const list = useCursorList<string>(vi.fn<Fetch>().mockResolvedValue(page(['a'])))

      await list.load()

      expect(list.headCursor.value).toBeNull()
    })
  })
})
