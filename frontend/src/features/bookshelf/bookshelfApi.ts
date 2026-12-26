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
