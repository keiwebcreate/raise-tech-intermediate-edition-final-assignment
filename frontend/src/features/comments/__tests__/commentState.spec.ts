import { describe, expect, it } from 'vitest'

import { addOwn, addPage, emptyList, removeComment, type CommentList } from '../commentState'
import { comment } from './fixtures'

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
