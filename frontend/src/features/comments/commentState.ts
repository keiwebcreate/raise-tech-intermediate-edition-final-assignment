import type { CursorPage } from '@/shared/useCursorList'
import type { Comment } from './commentsApi'

// コメントの並びの直し方。画面の部品から切り離し、元の値は変えずに新しい値を返す。
// 出す順は loaded →「さらに表示」→ own（間に、まだ読んでいないコメントがあるため）
export type CommentList = {
  loaded: Comment[] // サーバーから順に読んだ分
  own: Comment[] // 自分がここで書いて、まだ読んだ分に入っていないもの
  nextCursor: string | null
  removed: ReadonlySet<number> // 消した番号。あとから届いた返事の中にあっても出さない
}

export function emptyList(): CommentList {
  return { loaded: [], own: [], nextCursor: null, removed: new Set() }
}

const idsOf = (comments: Comment[]) => new Set(comments.map((comment) => comment.id))

// 読んだ1ページ分を足す（1ページ目も続きも同じ）
export function addPage(list: CommentList, page: CursorPage<Comment>): CommentList {
  const known = idsOf(list.loaded)
  const added = page.items.filter((item) => !known.has(item.id) && !list.removed.has(item.id))
  const arrived = idsOf(added)
  return {
    ...list,
    loaded: [...list.loaded, ...added],
    own: list.own.filter((item) => !arrived.has(item.id)),
    nextCursor: page.nextCursor,
  }
}

export function addOwn(list: CommentList, comment: Comment): CommentList {
  const known = list.removed.has(comment.id) || idsOf([...list.loaded, ...list.own]).has(comment.id)
  return known ? list : { ...list, own: [...list.own, comment] }
}

export function removeComment(list: CommentList, id: number): CommentList {
  return {
    ...list,
    loaded: list.loaded.filter((item) => item.id !== id),
    own: list.own.filter((item) => item.id !== id),
    removed: new Set([...list.removed, id]),
  }
}
