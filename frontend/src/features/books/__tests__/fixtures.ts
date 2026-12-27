import type { Book, BookCandidate, BookDetail } from '@/features/books/booksApi'
import type { BookshelfEntry } from '@/features/bookshelf/bookshelfApi'

// テストで使う本と記録
export const book: Book = {
  id: 7,
  title: '星を継ぐもの',
  authors: 'J・P・ホーガン',
  publisher: '東京創元社',
  publishedYear: 1980,
  isbn13: '9784488663018',
  source: 'ndl',
}

export function entry(values: Partial<BookshelfEntry> = {}): BookshelfEntry {
  return {
    id: 1,
    book,
    status: 'reading',
    rating: null,
    review: null,
    isPublic: true,
    coverUrl: null,
    finishedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...values,
  }
}

export function bookDetail(values: Partial<BookDetail> = {}): BookDetail {
  return {
    ...book,
    ratingAverage: null,
    ratingCount: 0,
    statusCounts: { read: 0, reading: 0, wantToRead: 0 },
    myEntry: null,
    ...values,
  }
}

export function candidate(values: Partial<BookCandidate> = {}): BookCandidate {
  return {
    ndlId: '000001',
    isbn13: null,
    title: '愚かな薔薇 上',
    authors: '恩田 陸',
    publisher: '徳間書店',
    publishedYear: 2024,
    bookId: null,
    myStatus: null,
    ...values,
  }
}
