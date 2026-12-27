import { describe, expect, it } from 'vitest'

import {
  addOwn,
  addPage,
  addReply,
  addReplyPage,
  emptyList,
  emptyTree,
  isRemoved,
  removeComment,
  removeFromTree,
  repliesOf,
  type CommentList,
  type CommentTree,
} from '../commentState'
import { comment, reply } from './fixtures'

const ids = (list: CommentList) => ({
  loaded: list.loaded.map((item) => item.id),
  own: list.own.map((item) => item.id),
})
const page = (numbers: number[], nextCursor: string | null = null) => ({
  items: numbers.map((id) => comment({ id })),
  nextCursor,
})

describe('commentState（コメントの並びの直し方）', () => {
  it('はじめは空', () => {
    expect(emptyList()).toMatchObject({ loaded: [], own: [], nextCursor: null })
  })

  it('読んだ分は、読んだ分の後ろに足して、目印を覚える', () => {
    const first = addPage(emptyList(), page([1, 2], 'next'))
    const second = addPage(first, page([3]))

    expect(first.nextCursor).toBe('next')
    expect(second.nextCursor).toBeNull()
    expect(ids(second)).toEqual({ loaded: [1, 2, 3], own: [] })
  })

  it('書いたものは、読んだ分とは別に、書いた順で持つ', () => {
    const list = addOwn(
      addOwn(addPage(emptyList(), page([1], 'next')), comment({ id: 8 })),
      comment({ id: 9 }),
    )

    expect(ids(list)).toEqual({ loaded: [1], own: [8, 9] })
  })

  it('同じものは2回足さない', () => {
    const list = addOwn(
      addOwn(addPage(emptyList(), page([1])), comment({ id: 9 })),
      comment({ id: 9 }),
    )

    expect(ids(addOwn(list, comment({ id: 1 })))).toEqual({ loaded: [1], own: [9] })
  })

  it('書いたものが続きに入っていたら、正しい位置に1回だけ出す', () => {
    const list = addOwn(addPage(emptyList(), page([1], 'next')), comment({ id: 3 }))

    expect(ids(addPage(list, page([2, 3])))).toEqual({ loaded: [1, 2, 3], own: [] })
  })

  it('1ページ目が届く前に書いたものは、残る', () => {
    const list = addOwn(emptyList(), comment({ id: 9 }))

    expect(ids(addPage(list, page([1], 'next')))).toEqual({ loaded: [1], own: [9] })
  })

  it('消したら、読んだ分からも書いた分からも外す', () => {
    const list = addOwn(addPage(emptyList(), page([1, 2])), comment({ id: 9 }))

    expect(ids(removeComment(removeComment(list, 1), 9))).toEqual({ loaded: [2], own: [] })
  })

  it('消したものは、あとから届いた続きの中にあっても出さない', () => {
    const list = removeComment(
      addOwn(addPage(emptyList(), page([1], 'next')), comment({ id: 3 })),
      3,
    )

    expect(ids(addPage(list, page([2, 3])))).toEqual({ loaded: [1, 2], own: [] })
  })

  it('消したものは、遅れて届いた「書いた」の返事でも出さない', () => {
    const list = removeComment(addPage(emptyList(), page([1, 2])), 2)

    expect(ids(addOwn(list, comment({ id: 2 })))).toEqual({ loaded: [1], own: [] })
  })

  it('元の値は変えない', () => {
    const list = addPage(emptyList(), page([1]))

    addOwn(list, comment({ id: 2 }))
    removeComment(list, 1)

    expect(ids(list)).toEqual({ loaded: [1], own: [] })
  })
})

describe('commentState（返信の並びの直し方）', () => {
  const pageOf = (items: ReturnType<typeof comment>[], nextCursor: string | null = null) => ({
    items,
    nextCursor,
  })
  // 一番上のコメント1と2があり、1の下に 返信11（1へ）→ 12（11へ）→ 13（12へ）、14（1へ）
  function tree(): CommentTree {
    const top = addPage(
      emptyList(),
      pageOf([comment({ id: 1, replyCount: 2, threadReplyCount: 4 }), comment({ id: 2 })]),
    )
    return addReplyPage(
      { ...emptyTree(), top },
      1,
      pageOf([
        reply({ id: 11, replyCount: 1 }),
        reply({ id: 12, replyCount: 1 }, 1, 11),
        reply({ id: 13 }, 1, 12),
        reply({ id: 14 }),
      ]),
    )
  }
  const replyIds = (value: CommentTree, root = 1) => ids(repliesOf(value, root))
  const find = (value: CommentTree, id: number) =>
    [value.top, ...value.replies.values()]
      .flatMap((list) => [...list.loaded, ...list.own])
      .find((item) => item.id === id)!
  const counts = (value: CommentTree, id: number) => {
    const { replyCount, threadReplyCount } = find(value, id)
    return { replyCount, threadReplyCount }
  }

  it('返信を読んだら、一番上のコメントごとの並びに持つ', () => {
    expect(replyIds(tree())).toEqual({ loaded: [11, 12, 13, 14], own: [] })
    expect(replyIds(tree(), 2)).toEqual({ loaded: [], own: [] })
  })

  it('一番上への返信を書くと、その並びに足して、同じ1件の両方の数を増やす', () => {
    const next = addReply(tree(), reply({ id: 20 }))

    expect(replyIds(next)).toEqual({ loaded: [11, 12, 13, 14], own: [20] })
    expect(counts(next, 1)).toEqual({ replyCount: 3, threadReplyCount: 5 })
  })

  it('返信への返信を書くと、返信先の返信の数と、一番上の下の数を増やす', () => {
    const next = addReply(tree(), reply({ id: 20 }, 1, 12))

    expect(counts(next, 12).replyCount).toBe(2)
    expect(counts(next, 1)).toEqual({ replyCount: 2, threadReplyCount: 5 })
  })

  it('同じ返事が2回来ても、数は1回だけ増える', () => {
    const next = addReply(addReply(tree(), reply({ id: 20 })), reply({ id: 20 }))

    expect(replyIds(next).own).toEqual([20])
    expect(counts(next, 1).threadReplyCount).toBe(5)
  })

  it('まだ読んでいない並びに書き、あとで1ページ目が届いても、消えず、2回出ない', () => {
    const written = addReply(tree(), reply({ id: 20 }, 2))

    expect(replyIds(addReplyPage(written, 2, pageOf([reply({ id: 19 }, 2)], 'next')), 2)).toEqual({
      loaded: [19],
      own: [20],
    })
    expect(
      replyIds(addReplyPage(written, 2, pageOf([reply({ id: 19 }, 2), reply({ id: 20 }, 2)])), 2),
    ).toEqual({ loaded: [19, 20], own: [] })
  })

  it('3段の途中を消すと、下の返信もまとめて外し、数は外した分だけ減らす', () => {
    const next = removeFromTree(tree(), 12)

    expect(replyIds(next)).toEqual({ loaded: [11, 14], own: [] })
    expect(counts(next, 11).replyCount).toBe(0)
    expect(counts(next, 1)).toEqual({ replyCount: 2, threadReplyCount: 2 })
  })

  it('一番上に直接付いた返信を消すと、一番上の2つの数が減る。書いた分の返信も外す', () => {
    const next = removeFromTree(addReply(tree(), reply({ id: 20 }, 1, 13)), 11)

    expect(replyIds(next)).toEqual({ loaded: [14], own: [] })
    expect(counts(next, 1)).toEqual({ replyCount: 1, threadReplyCount: 1 })
  })

  it('数は 0 より小さくしない', () => {
    const top = addPage(emptyList(), pageOf([comment({ id: 1 })]))
    const value = addReplyPage({ ...emptyTree(), top }, 1, pageOf([reply({ id: 11 })]))

    expect(counts(removeFromTree(value, 11), 1)).toEqual({ replyCount: 0, threadReplyCount: 0 })
  })

  it('2回消しても、数は1回だけ減る', () => {
    const next = removeFromTree(removeFromTree(tree(), 14), 14)

    expect(counts(next, 1)).toEqual({ replyCount: 1, threadReplyCount: 3 })
  })

  it('一番上を消すと、返信の並びごと外し、遅れて届いた返信も出さない', () => {
    const next = removeFromTree(tree(), 1)

    expect(ids(next.top)).toEqual({ loaded: [2], own: [] })
    expect(replyIds(next)).toEqual({ loaded: [], own: [] })
    expect(replyIds(addReplyPage(next, 1, pageOf([reply({ id: 15 })])))).toEqual({
      loaded: [],
      own: [],
    })
    expect(replyIds(addReply(next, reply({ id: 21 })))).toEqual({ loaded: [], own: [] })
    expect(isRemoved(next, reply({ id: 11 }))).toBe(true)
  })

  it('消した返信と、その下の返信は、あとから届いた続きの中にあっても出さない', () => {
    const next = addReplyPage(
      removeFromTree(tree(), 12),
      1,
      pageOf([reply({ id: 13 }, 1, 12), reply({ id: 15 }, 1, 13), reply({ id: 16 })]),
    )

    expect(replyIds(next).loaded).toEqual([11, 14, 16])
    expect(isRemoved(next, reply({ id: 15 }, 1, 13))).toBe(true)
  })

  it('消した返信への返信が、遅れて「書いた」と届いても出さず、数も増やさない', () => {
    const next = addReply(removeFromTree(tree(), 14), reply({ id: 20 }, 1, 14))

    expect(replyIds(next).own).toEqual([])
    expect(counts(next, 1).threadReplyCount).toBe(3)
  })

  it('元の値は変えない', () => {
    const value = tree()

    addReply(value, reply({ id: 20 }))
    removeFromTree(value, 12)

    expect(replyIds(value)).toEqual({ loaded: [11, 12, 13, 14], own: [] })
    expect(counts(value, 1)).toEqual({ replyCount: 2, threadReplyCount: 4 })
  })
})
