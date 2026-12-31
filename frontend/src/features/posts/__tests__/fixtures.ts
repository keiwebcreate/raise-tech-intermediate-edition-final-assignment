import type { Post, PostDetail } from '@/features/posts/postsApi'

export type PostValues = Partial<Omit<Post, 'content'>> & { content?: string }

export function post(values: PostValues = {}): Post & { content: string } {
  return {
    id: 1,
    type: 'normal',
    content: '『星を継ぐもの』読了。後半の展開に驚いた。',
    author: { id: 1, username: 'taro', displayName: 'たろう', iconUrl: null },
    book: null,
    group: null,
    event: null,
    article: null,
    media: [],
    createdAt: '2026-12-27T02:00:00.000000Z',
    editedAt: null,
    mine: true,
    canDelete: true,
    likeCount: 0,
    liked: false,
    commentCount: 0,
    repostCount: 0,
    reposted: false,
    canRepost: true,
    ...values,
  }
}

// 投稿の詳細の形。自分（taro）の投稿
export function postDetail(values: Partial<PostDetail> = {}): PostDetail {
  return {
    ...post(),
    event: null,
    article: null,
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
    ...values,
  }
}
