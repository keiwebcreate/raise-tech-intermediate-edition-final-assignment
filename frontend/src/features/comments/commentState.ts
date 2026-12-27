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
  // 消した返信への返信も出さない（返信先は、返信より先に並んでいる）
  const removed = new Set(list.removed)
  for (const item of page.items) {
    if (item.parentCommentId !== null && removed.has(item.parentCommentId)) removed.add(item.id)
  }
  const added = page.items.filter((item) => !known.has(item.id) && !removed.has(item.id))
  const arrived = idsOf(added)
  return {
    loaded: [...list.loaded, ...added],
    own: list.own.filter((item) => !arrived.has(item.id)),
    nextCursor: page.nextCursor,
    removed,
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

// 出す順の1行ずつ。comment がない行は「さらに表示」。
// 1つの並びにして番号で見分けるので、own から loaded へ移っても、画面の部品は作り直されない
export type Row = { key: number | 'more'; comment: Comment | null }

export function rowsOf(list: CommentList): Row[] {
  const row = (comment: Comment): Row => ({ key: comment.id, comment })
  const more: Row[] = list.nextCursor === null ? [] : [{ key: 'more', comment: null }]
  return [...list.loaded.map(row), ...more, ...list.own.map(row)]
}

// ---- 返信（一番上のコメントの id ごとに、並びを1つ持つ） ----

export type CommentTree = {
  top: CommentList // 投稿に直接付いたコメント
  replies: ReadonlyMap<number, CommentList>
}

export function emptyTree(): CommentTree {
  return { top: emptyList(), replies: new Map() }
}

export function repliesOf(tree: CommentTree, rootId: number): CommentList {
  return tree.replies.get(rootId) ?? emptyList()
}

const itemsOf = (list: CommentList) => [...list.loaded, ...list.own]

function withReplies(tree: CommentTree, rootId: number, list: CommentList): CommentTree {
  return { ...tree, replies: new Map([...tree.replies, [rootId, list]]) }
}

// 1件を書き換える（どの並びにあっても）
function update(tree: CommentTree, id: number, change: (item: Comment) => Comment): CommentTree {
  const apply = (list: CommentList): CommentList => ({
    ...list,
    loaded: list.loaded.map((item) => (item.id === id ? change(item) : item)),
    own: list.own.map((item) => (item.id === id ? change(item) : item)),
  })
  return {
    top: apply(tree.top),
    replies: new Map([...tree.replies].map(([rootId, list]) => [rootId, apply(list)])),
  }
}

// 返信先の「返信」の数と、一番上の「返信を表示」の数を変える。0 より小さくしない
function addCounts(
  tree: CommentTree,
  rootId: number,
  parentId: number,
  direct: number,
  thread: number,
): CommentTree {
  const counted = update(tree, parentId, (item) => ({
    ...item,
    replyCount: Math.max(0, item.replyCount + direct),
  }))
  return update(counted, rootId, (item) => ({
    ...item,
    threadReplyCount: Math.max(0, item.threadReplyCount + thread),
  }))
}

export function addReplyPage(
  tree: CommentTree,
  rootId: number,
  page: CursorPage<Comment>,
): CommentTree {
  if (tree.top.removed.has(rootId)) return tree
  return withReplies(tree, rootId, addPage(repliesOf(tree, rootId), page))
}

// 返信を書いた
export function addReply(tree: CommentTree, reply: Comment): CommentTree {
  const { rootCommentId: rootId, parentCommentId: parentId } = reply
  if (rootId === null || parentId === null || tree.top.removed.has(rootId)) return tree
  const list = repliesOf(tree, rootId)
  if (list.own.some((item) => item.id === reply.id) || list.removed.has(reply.id)) return tree
  // 送っているあいだに返信先を消していたら、この返信も消えている
  if (list.removed.has(parentId)) {
    return withReplies(tree, rootId, removeComment(list, reply.id))
  }
  return addCounts(withReplies(tree, rootId, addOwn(list, reply)), rootId, parentId, 1, 1)
}

export function isRemoved(tree: CommentTree, comment: Comment): boolean {
  if (comment.rootCommentId === null) return tree.top.removed.has(comment.id)
  return (
    tree.top.removed.has(comment.rootCommentId) ||
    repliesOf(tree, comment.rootCommentId).removed.has(comment.id)
  )
}

// 消した・もう消えていた。下に付いた返信もまとめて外す
export function removeFromTree(tree: CommentTree, id: number): CommentTree {
  if (itemsOf(tree.top).some((item) => item.id === id)) {
    const replies = new Map(tree.replies)
    replies.delete(id)
    return { top: removeComment(tree.top, id), replies }
  }

  for (const [rootId, list] of tree.replies) {
    const target = itemsOf(list).find((item) => item.id === id)
    if (!target) continue
    // 返信の id は返信先より必ず大きいので、小さい順に見れば、下の返信を集められる
    const doomed = new Set([id])
    for (const item of itemsOf(list).sort((a, b) => a.id - b.id)) {
      if (item.parentCommentId !== null && doomed.has(item.parentCommentId)) doomed.add(item.id)
    }
    const next = withReplies(tree, rootId, [...doomed].reduce(removeComment, list))
    return addCounts(next, rootId, target.parentCommentId!, -1, -doomed.size)
  }

  return tree
}
