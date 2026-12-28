// イベントの状態・立場・できる操作の出し方（docs/features/event.md 3.1・4.3・4.4、screen-design.md 4.2）。
// 状態はサーバーが決めた status のとおり（開いたままの画面では、自動で変えない）
import type { EventSummary } from './eventsApi'

export type EventAction = 'apply' | 'waitlist' | 'cancel' | 'cancelWaiting'

export function statusText(event: EventSummary): string {
  const { status, capacity, participantCount, waitingCount } = event
  switch (status) {
    case 'open':
      return `残り${capacity - participantCount}席`
    case 'full':
      return waitingCount > 0 ? `満席（キャンセル待ち ${waitingCount}人）` : '満席'
    case 'closed':
      return participantCount >= capacity ? '締め切り（満席）' : '締め切り'
    case 'ongoing':
      return '開催中'
    case 'ended':
      return '終了'
    case 'canceled':
      return '中止'
  }
}

// 「参加 3/6人」。参加者のボタンの名前でも使う
export const attendanceText = ({ capacity, participantCount }: EventSummary): string =>
  `参加 ${participantCount}/${capacity}人`

export function countText(event: EventSummary): string {
  const count = attendanceText(event)
  return event.status === 'open' ? `（${count}）` : count
}

export function roleText({ myRole, myWaitingNumber, status }: EventSummary): string {
  switch (myRole) {
    case 'host':
      return '開催者'
    case 'participating':
      // 終わった・中止になったイベントに「予定」は合わない
      return status === 'ended' || status === 'canceled' ? '参加者' : '参加予定'
    case 'waiting':
      return `キャンセル待ち（${myWaitingNumber}番目）`
    case null:
      return ''
  }
}

const beforeStart = ({ status }: EventSummary) =>
  status === 'open' || status === 'full' || status === 'closed'

// 開催者の操作（event.md 4.6・4.7）。開催者かどうかは、使う側が見る。
// 変更は開始の前だけ、中止は終了の前だけ
export const canEdit = (event: EventSummary): boolean => beforeStart(event)
export const canCallOff = (event: EventSummary): boolean =>
  beforeStart(event) || event.status === 'ongoing'

// 申し込み・取り消しは、開始の前（募集中・満席・締め切り）だけ
export function actionFor(event: EventSummary): EventAction | null {
  const { status, myRole } = event
  if (!beforeStart(event) || myRole === 'host') return null
  if (myRole === 'participating') return 'cancel'
  if (myRole === 'waiting') return 'cancelWaiting'
  if (status === 'closed') return null
  return status === 'open' ? 'apply' : 'waitlist'
}

export function canCancel(event: EventSummary): boolean {
  const action = actionFor(event)
  return action === 'cancel' || action === 'cancelWaiting'
}

// 取り消しの確認の文。開いたままの画面で締め切りを過ぎたときも、申し込み直せないと伝える
export function cancelMessage(event: EventSummary, now: Date): string {
  if (event.myRole === 'waiting') return 'キャンセル待ちを取り消しますか？'
  const closed = event.status === 'closed' || Date.parse(event.deadlineAt) <= now.getTime()
  return closed
    ? '参加を取り消しますか？ 締め切りを過ぎているため、申し込み直しはできません'
    : '参加を取り消しますか？ 席はキャンセル待ちの人に回ります。申し込み直すと、空きがなければキャンセル待ちの最後になります'
}
