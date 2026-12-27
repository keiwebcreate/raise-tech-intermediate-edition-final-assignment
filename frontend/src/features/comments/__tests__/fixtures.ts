import type { Comment } from '../commentsApi'

// 他の人（花子）の、投稿 1 へのコメント
export function comment(values: Partial<Comment> = {}): Comment {
  return {
    id: 1,
    postId: 1,
    parentCommentId: null,
    rootCommentId: null,
    replyTo: null,
    content: '参加します！',
    author: {
      id: 2,
      username: 'hanako',
      displayName: '花子',
      iconUrl: null,
      isMe: false,
      following: false,
      followedBy: false,
      bio: null,
    },
    createdAt: '2026-12-27T02:00:00.000000Z',
    likeCount: 0,
    liked: false,
    replyCount: 0,
    threadReplyCount: 0,
    mine: false,
    canDelete: false,
    ...values,
  }
}

// 自分（taro）のコメント
export function myComment(values: Partial<Comment> = {}): Comment {
  return comment({
    author: {
      id: 1,
      username: 'taro',
      displayName: 'たろう',
      iconUrl: null,
      isMe: true,
      following: false,
      followedBy: false,
      bio: null,
    },
    mine: true,
    canDelete: true,
    ...values,
  })
}

// コメント root に付いた返信（parent を省くと、そのコメントに直接付いたもの）
export function reply(values: Partial<Comment> & { id: number }, root = 1, parent = root): Comment {
  return comment({
    parentCommentId: parent,
    rootCommentId: root,
    replyTo: { id: 2, username: 'hanako', displayName: '花子', iconUrl: null },
    ...values,
  })
}
