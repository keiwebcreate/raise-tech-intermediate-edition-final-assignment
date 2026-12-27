import type { Book } from '@/features/books/booksApi'
import { api } from '@/shared/api/client'
import type { CursorPage } from '@/shared/useCursorList'

// 本棚の API（docs/features/book.md 8.3、形は detailed-design.md 3.2）
export type ShelfStatus = 'want_to_read' | 'reading' | 'read'
export type ShelfFilter = ShelfStatus | 'all'

export type BookshelfEntry = {
  id: number
  book: Book
  status: ShelfStatus
  rating: number | null
  review: string | null
  isPublic: boolean
  coverUrl: string | null
  finishedAt: string | null
  createdAt: string
  updatedAt: string
}

export type EntryInput = {
  status: ShelfStatus
  rating: number | null
  review: string
  isPublic: boolean
  // 表紙：一時置き場のキーで付ける・差し替える、null で外す、送らなければそのまま
  coverKey?: string | null
}

// 表紙の画像を送る（post.md 7.1）。返るのは一時置き場のキーと、見本に使う URL
export async function uploadCover(file: File): Promise<{ key: string; url: string }> {
  const body = new FormData()
  body.append('file', file)
  const { data } = await api.post<{ key: string; url: string }>('/media/covers', body)
  return data
}

export async function saveEntry(bookId: number, input: EntryInput): Promise<BookshelfEntry> {
  const { data } = await api.put<BookshelfEntry>(`/bookshelf/${bookId}`, input)
  return data
}

export async function removeEntry(bookId: number): Promise<void> {
  await api.delete(`/bookshelf/${bookId}`)
}

export async function fetchShelf(
  username: string,
  status: ShelfFilter,
  cursor: string | null,
): Promise<CursorPage<BookshelfEntry>> {
  const { data } = await api.get<CursorPage<BookshelfEntry>>(
    `/users/${encodeURIComponent(username)}/bookshelf`,
    {
      params: cursor === null ? { status } : { status, cursor },
    },
  )
  return data
}
