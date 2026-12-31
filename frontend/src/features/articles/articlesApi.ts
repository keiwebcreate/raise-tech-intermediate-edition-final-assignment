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

// 公開・編集で送る形。画像はキーだけを送る（imageUrl を付けると 422 になる）
export type ArticleBlockInput =
  | { type: 'heading' | 'paragraph' | 'quote'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; imageKey: string | null; caption: string }
export type ArticleInput = {
  title: string
  headerImageKey: string | null
  blocks: ArticleBlockInput[]
  bookId: number | null
}

// 公開。groupId は必ず渡す（省くと、サーバーは全員に公開する）。下書きから公開するときは draftId も渡す
export async function createArticle(
  input: ArticleInput & { groupId: number | null; requestKey: string; draftId?: number },
): Promise<Post> {
  const { data } = await api.post<Post>('/articles', input)
  return data
}

// 公開した記事の編集。変えた項目だけを渡す（出す場所は変えられない）
export async function updateArticle(id: number, input: Partial<ArticleInput>): Promise<Post> {
  const { data } = await api.patch<Post>(`/articles/${id}`, input)
  return data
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
