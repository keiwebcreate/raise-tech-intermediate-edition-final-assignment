import type { BookshelfEntry, ShelfStatus } from '@/features/bookshelf/bookshelfApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// 本の API（docs/features/book.md 8.1・8.2、形は detailed-design.md 3.2）
export type Book = {
  id: number
  title: string
  authors: string | null
  publisher: string | null
  publishedYear: number | null
  isbn13: string | null
  source: 'ndl' | 'manual'
}

// 投稿に付ける本。本を選ぶモーダル（M-07）が返し、入力欄のカードに出す
export type AttachedBook = Pick<Book, 'id' | 'title' | 'authors'>

// NDL サーチの検索の結果（まだ取り込んでいないこともある）
export type BookCandidate = {
  ndlId: string
  isbn13: string | null
  title: string
  authors: string | null
  publisher: string | null
  publishedYear: number | null
  bookId: number | null
  myStatus: ShelfStatus | null
}

export type BookDetail = Book & {
  ratingAverage: number | null
  ratingCount: number
  statusCounts: { read: number; reading: number; wantToRead: number }
  myEntry: BookshelfEntry | null
}

export type Review = {
  user: { id: number; username: string; displayName: string; iconUrl: string | null }
  rating: number | null
  review: string
  updatedAt: string
}

export type ManualBookInput = {
  title: string
  authors: string
  publisher: string
  publishedYear: string
  isbn: string
}

export async function searchBooks(
  q: string,
  cursor: string | null,
): Promise<CursorPage<BookCandidate>> {
  const { data } = await api.get<CursorPage<BookCandidate>>('/books/search', {
    params: cursor === null ? { q } : { q, cursor },
  })
  return data
}

export async function importBook(ndlId: string): Promise<Book> {
  const { data } = await api.post<Book>('/books/import', { ndlId })
  return data
}

export async function createBook(input: ManualBookInput): Promise<Book> {
  const { data } = await api.post<Book>('/books', input)
  return data
}

export async function fetchBook(id: number): Promise<BookDetail> {
  const { data } = await api.get<BookDetail>(`/books/${id}`)
  return data
}

export async function fetchReviews(id: number, cursor: string | null): Promise<CursorPage<Review>> {
  const { data } = await api.get<CursorPage<Review>>(`/books/${id}/reviews`, {
    params: cursor === null ? {} : { cursor },
  })
  return data
}
