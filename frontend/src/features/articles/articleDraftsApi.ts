import type { AttachedBook } from '@/features/books/booksApi'
import type { GroupOption } from '@/features/groups/groupsApi'
import { api } from '@/shared/api/client'
import type { ArticleBlock, ArticleInput } from './articlesApi'

// 記事の下書きの API と形（docs/features/article.md 4.5）。テストで丸ごと差し替えるので、計算だけの関数は置かない

// 詳細・作る・保存の返事は同じ形
export type SavedArticleDraft = {
  id: number
  title: string
  headerImage: { key: string; url: string } | null
  blocks: ArticleBlock[]
  group: GroupOption | null
  book: AttachedBook | null
  createdAt: string
  updatedAt: string
}
// 一覧の1件
export type ArticleDraftSummary = Pick<SavedArticleDraft, 'id' | 'title' | 'updatedAt'> & {
  excerpt: string
}

// 下書きは本人だけのものなので、読み込みにも verifyUser を付ける
export async function fetchArticleDrafts(): Promise<ArticleDraftSummary[]> {
  const { data } = await api.get<{ items: ArticleDraftSummary[] }>('/articles/drafts', {
    verifyUser: true,
  })
  return data.items
}

export async function fetchArticleDraft(id: number): Promise<SavedArticleDraft> {
  const { data } = await api.get<SavedArticleDraft>(`/articles/drafts/${id}`, { verifyUser: true })
  return data
}

export async function createArticleDraft(
  input: ArticleInput & { groupId: number | null },
): Promise<SavedArticleDraft> {
  const { data } = await api.post<SavedArticleDraft>('/articles/drafts', input)
  return data
}

// groupId を渡さなければ、下書きの出す場所は変わらない
export async function updateArticleDraft(
  id: number,
  input: ArticleInput & { groupId?: number | null },
): Promise<SavedArticleDraft> {
  const { data } = await api.patch<SavedArticleDraft>(`/articles/drafts/${id}`, input)
  return data
}

export async function deleteArticleDraft(id: number): Promise<void> {
  await api.delete(`/articles/drafts/${id}`)
}
