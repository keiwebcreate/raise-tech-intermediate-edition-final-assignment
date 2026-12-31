import type { Post } from '@/features/posts/postsApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// 記事の API と形（docs/features/article.md 4.5）。テストで丸ごと差し替えるので、計算だけの関数は置かない

// 一覧のカードの中身
export type ArticleCard = {
  title: string
  headerImageUrl: string | null
  excerpt: string // 100文字まで。「…」もサーバーが付ける
  readingMinutes: number
}
export type ArticleBlock =
  | { type: 'heading' | 'paragraph' | 'quote'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; imageKey: string; caption: string; imageUrl: string }
// 詳細の全文。imageUrl は期限付き
export type ArticleDetail = ArticleCard & {
  headerImageKey: string | null
  blocks: ArticleBlock[]
}

// プロフィールの「記事」タブ（profile.md 7.1）
export async function fetchUserArticles(
  username: string,
  cursor: string | null,
): Promise<CursorPage<Post>> {
  const { data } = await api.get<CursorPage<Post>>(
    `/users/${encodeURIComponent(username)}/articles`,
    { params: cursor === null ? {} : { cursor } },
  )
  return data
}
