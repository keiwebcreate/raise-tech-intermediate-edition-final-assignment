import type { Post } from '@/features/posts/postsApi'

export function post(values: Partial<Post> = {}): Post {
  return {
    id: 1,
    type: 'normal',
    content: '『星を継ぐもの』読了。後半の展開に驚いた。',
    author: { id: 1, username: 'taro', displayName: 'たろう', iconUrl: null },
    book: null,
    media: [],
    createdAt: '2026-12-27T02:00:00.000000Z',
    editedAt: null,
    mine: true,
    canDelete: true,
    ...values,
  }
}
