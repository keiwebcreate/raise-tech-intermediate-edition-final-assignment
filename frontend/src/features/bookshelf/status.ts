import type { ShelfStatus } from './bookshelfApi'

// 本棚の状態の、画面での呼び名（book.md 4.2）。並びは画面の順
export const SHELF_STATUSES: { value: ShelfStatus; label: string }[] = [
  { value: 'want_to_read', label: '読みたい' },
  { value: 'reading', label: '読書中' },
  { value: 'read', label: '読了' },
]

export function statusLabel(status: ShelfStatus): string {
  return SHELF_STATUSES.find((item) => item.value === status)?.label ?? ''
}
