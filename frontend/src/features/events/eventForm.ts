// イベントの入力の決まり（docs/features/event.md 3章・5章）。画面を持たない関数だけ。
// 文言と境目は、サーバーの確かめと同じにする
import { toJapanFields } from '@/shared/date'
import { countCharacters, trimContent } from '@/shared/text'
import type { EventCopy, EventDetail, EventInput } from './eventsApi'

export type DateTimeFields = { date: string; hour: string; minute: string } // 空は ''

export type EventFormFields = {
  title: string
  starts: DateTimeFields
  ends: DateTimeFields
  locationType: 'venue' | 'online'
  venue: string
  onlineUrl: string
  capacity: string
  deadline: DateTimeFields
}

export const EVENT_TITLE_MAX_LENGTH = 50
const VENUE_MAX_LENGTH = 100
const URL_MAX_LENGTH = 500
const DURATION_MAX_MS = 7 * 24 * 60 * 60 * 1000
// サーバーの Event::ONLINE_URL_FORMAT と同じ形
const ONLINE_URL_FORMAT = /^https:\/\/[^\p{White_Space}\p{Cc}/?#]+[^\p{White_Space}\p{Cc}]*$/u

const emptyDateTime = (): DateTimeFields => ({ date: '', hour: '', minute: '' })

export function emptyEventFields(): EventFormFields {
  return {
    title: '',
    starts: emptyDateTime(),
    ends: emptyDateTime(),
    locationType: 'venue',
    venue: '',
    onlineUrl: '',
    capacity: '',
    deadline: emptyDateTime(),
  }
}

// 今のイベントを、入力の欄の形にする（編集）
export function fromEvent(event: EventDetail): EventFormFields {
  return {
    title: event.title,
    starts: toJapanFields(event.startsAt),
    ends: toJapanFields(event.endsAt),
    locationType: event.locationType,
    venue: event.venue ?? '',
    onlineUrl: event.onlineUrl ?? '',
    capacity: String(event.capacity),
    deadline: toJapanFields(event.deadlineAt),
  }
}

// 複製の元を、入力の欄の形にする。開始・終了・締め切りは空（入れ直してもらう）
export function fromCopy(copy: EventCopy): EventFormFields {
  return {
    ...emptyEventFields(),
    title: copy.title,
    locationType: copy.locationType,
    venue: copy.venue ?? '',
    onlineUrl: copy.onlineUrl ?? '',
    capacity: String(copy.capacity),
  }
}

// 開始に合わせて、自分で触っていない終了の日付（時・分は入れない）と締め切りを入れる
export function followStart(
  fields: EventFormFields,
  touched: { endDate: boolean; deadline: boolean },
): EventFormFields {
  return {
    ...fields,
    ends: touched.endDate ? fields.ends : { ...fields.ends, date: fields.starts.date },
    deadline: touched.deadline ? fields.deadline : { ...fields.starts },
  }
}

// 日本時間の日時。どれかが空、または読めなければ null
function toIso({ date, hour, minute }: DateTimeFields): string | null {
  if (date === '' || hour === '' || minute === '') return null
  const iso = `${date}T${hour}:${minute}:00+09:00`
  return Number.isNaN(Date.parse(iso)) ? null : iso
}

function toTime(fields: DateTimeFields): number | null {
  const iso = toIso(fields)
  return iso === null ? null : Date.parse(iso)
}

// 全角の数字も受ける。数字だけでなければ null
function toCapacity(text: string): number | null {
  const normalized = trimContent(text.normalize('NFKC'))
  return /^\d+$/.test(normalized) ? Number(normalized) : null
}

// 以下の確かめは、1つの項目で上から最初の1つだけ返す（誤りがなければ ''）
function titleError(title: string): string {
  const text = trimContent(title)
  if (text === '') return '題名を入力してください'
  if (countCharacters(text) > EVENT_TITLE_MAX_LENGTH) return '題名は50文字以内で入力してください'
  return ''
}

// kept：編集で、はじめの値を変えていない（今の時刻との比べをしない。サーバーと同じ）
function startsError(starts: number | null, now: Date, kept: boolean): string {
  if (starts === null) return '開始日時を入力してください'
  if (kept) return ''
  if (starts <= now.getTime()) return '開始日時は今より後にしてください'
  const oneYearLater = new Date(now)
  oneYearLater.setUTCFullYear(oneYearLater.getUTCFullYear() + 1)
  return starts > oneYearLater.getTime() ? '開始日時は1年以内にしてください' : ''
}

function endsError(ends: number | null, starts: number | null): string {
  if (ends === null) return '終了日時を入力してください'
  if (starts === null) return ''
  if (ends <= starts) return '終了日時は開始日時より後にしてください'
  return ends - starts > DURATION_MAX_MS ? '終了日時は開始から7日以内にしてください' : ''
}

function venueError(venue: string): string {
  const text = trimContent(venue)
  if (text === '') return '会場を入力してください'
  return countCharacters(text) > VENUE_MAX_LENGTH ? '会場は100文字以内で入力してください' : ''
}

function onlineUrlError(onlineUrl: string): string {
  const text = trimContent(onlineUrl)
  if (!ONLINE_URL_FORMAT.test(text)) return 'https:// で始まる URL を入力してください'
  return countCharacters(text) > URL_MAX_LENGTH ? 'URL は500文字以内で入力してください' : ''
}

function capacityError(text: string): string {
  const capacity = toCapacity(text)
  const valid = capacity !== null && capacity >= 2 && capacity <= 100
  return valid ? '' : '定員は2〜100人で入力してください'
}

function deadlineError(
  deadline: number | null,
  starts: number | null,
  now: Date,
  kept: boolean,
): string {
  if (deadline === null) return '締め切りを入力してください'
  const past = !kept && deadline <= now.getTime()
  const late = past || (starts !== null && deadline > starts)
  return late ? '締め切りは今より後で、開始日時までにしてください' : ''
}

// キーはサーバーの field と同じ名前。順番は画面の欄の順（最初の誤りの欄へ移るため）。
// before（編集のはじめの欄）を渡すと、変えていない開始と締め切りは、今の時刻と比べない
export function validateEvent(
  fields: EventFormFields,
  now: Date,
  before?: EventFormFields,
): Record<string, string> {
  const starts = toTime(fields.starts)
  const deadline = toTime(fields.deadline)
  const startsKept = before !== undefined && starts === toTime(before.starts)
  const deadlineKept = before !== undefined && deadline === toTime(before.deadline)
  const place: Record<string, string> =
    fields.locationType === 'venue'
      ? { 'event.venue': venueError(fields.venue) }
      : { 'event.onlineUrl': onlineUrlError(fields.onlineUrl) }
  const checks = {
    'event.title': titleError(fields.title),
    'event.startsAt': startsError(starts, now, startsKept),
    'event.endsAt': endsError(toTime(fields.ends), starts),
    ...place,
    'event.capacity': capacityError(fields.capacity),
    'event.deadlineAt': deadlineError(deadline, starts, now, deadlineKept),
  }
  return Object.fromEntries(Object.entries(checks).filter(([, message]) => message !== ''))
}

// 変えた項目だけ。送る形にしてから比べるので、全角の数字や前後の空白だけの違いは、変えていない。
// 場所の種類を変えたときは、種類と新しいほうの欄になる。validateEvent が {} のときだけ呼ぶ
export function changedInput(before: EventFormFields, now: EventFormFields): Partial<EventInput> {
  const previous: Record<string, unknown> = toEventInput(before)
  return Object.fromEntries(
    Object.entries(toEventInput(now)).filter(([key, value]) => previous[key] !== value),
  ) as Partial<EventInput>
}

// validateEvent が {} のときだけ呼ぶ
export function toEventInput(fields: EventFormFields): EventInput {
  const common = {
    title: trimContent(fields.title),
    startsAt: toIso(fields.starts) ?? '',
    endsAt: toIso(fields.ends) ?? '',
    capacity: toCapacity(fields.capacity) ?? 0,
    deadlineAt: toIso(fields.deadline) ?? '',
  }
  return fields.locationType === 'venue'
    ? { ...common, locationType: 'venue', venue: trimContent(fields.venue) }
    : { ...common, locationType: 'online', onlineUrl: trimContent(fields.onlineUrl) }
}
