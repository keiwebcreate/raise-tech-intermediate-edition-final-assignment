import type { Book } from '@/features/books/booksApi'
import type { GroupOption } from '@/features/groups/groupsApi'
import type { EventFormFields } from '../eventForm'
import { book } from '../../books/__tests__/fixtures'

// API の9項目だけ。日時・画像・参加者を、複製元に紛れ込ませない。
export type CopyFixture = {
  title: string
  content: string
  locationType: 'venue' | 'online'
  venue: string | null
  onlineUrl: string | null
  capacity: number
  book: Book | null
  group: GroupOption | null
  groupPostable: boolean
}

export const COPY_MESSAGE =
  '元のグループには投稿できないため、出す場所を『自分のタイムライン』にしました'

export function copySource(values: Partial<CopyFixture> = {}): CopyFixture {
  return {
    title: '写した読書会',
    content: '写した説明',
    locationType: 'online',
    venue: null,
    onlineUrl: 'https://meet.example/copy',
    capacity: 8,
    book,
    group: null,
    groupPostable: true,
    ...values,
  }
}

export function copyFields(values: Partial<EventFormFields> = {}): EventFormFields {
  return {
    title: '写した読書会',
    starts: { date: '', hour: '', minute: '' },
    ends: { date: '', hour: '', minute: '' },
    deadline: { date: '', hour: '', minute: '' },
    locationType: 'online',
    venue: '',
    onlineUrl: 'https://meet.example/copy',
    capacity: '8',
    ...values,
  }
}

export function copyDraft() {
  return {
    kind: 'event' as const,
    content: '写した説明',
    book,
    event: copyFields(),
    dropped: { id: 8, from: '元の読書会', message: COPY_MESSAGE },
  }
}
