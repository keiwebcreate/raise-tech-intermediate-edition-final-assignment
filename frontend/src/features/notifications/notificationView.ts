import type { NotificationItem } from './notificationsApi'

// 通知1件の出し方（notification.md 3.1）。文・押したときの行き先・左の印を決める
export type NotificationView = {
  text: string
  to: string | null // null は押せない
  mark: 'person' | 'event' | 'group'
}

// 数の読み方。サーバーは100まで数えてやめる（notification.md 7章）
export function countLabel(count: number): string {
  return count >= 100 ? '100件以上' : `${count}件`
}

export function notificationView(item: NotificationItem): NotificationView {
  const { actor } = item
  const name = actor?.displayName ?? 'だれか' // した人がいない通知は、DB の決まりでは起きない
  const subject = `『${item.subjectText ?? ''}』`
  const yours = item.isArticle ? 'あなたの記事' : 'あなたの投稿'
  const post = item.postId === null ? null : `/posts/${item.postId}`
  const group = item.groupId === null ? null : `/groups/${item.groupId}`

  const byPerson = (text: string, to: string | null): NotificationView => ({
    text,
    to,
    mark: 'person',
  })
  const aboutEvent = (text: string, to: string | null): NotificationView => ({
    text,
    to,
    mark: 'event',
  })
  const aboutGroup = (text: string, to: string | null): NotificationView => ({
    text,
    to,
    mark: 'group',
  })

  switch (item.type) {
    case 'post_liked':
      return byPerson(`${name}さんが${yours}にいいねしました`, post)
    case 'comment_liked':
      return byPerson(`${name}さんがあなたのコメントにいいねしました`, post)
    case 'post_commented':
      return byPerson(`${name}さんが${yours}にコメントしました`, post)
    case 'comment_replied':
      return byPerson(`${name}さんがあなたのコメントに返信しました`, post)
    case 'followed':
      return byPerson(`${name}さんにフォローされました`, actor && `/users/${actor.username}`)
    case 'post_reposted':
      return byPerson(`${name}さんが${yours}をリポストしました`, post)
    case 'event_applied':
      return byPerson(`${name}さんが${subject}に申し込みました`, post)
    case 'event_waitlisted':
      return byPerson(`${name}さんが${subject}のキャンセル待ちに申し込みました`, post)
    case 'event_participation_canceled':
      return byPerson(`${name}さんが${subject}の参加を取り消しました`, post)
    case 'event_promoted':
      return aboutEvent(
        `${subject}の参加が決まりました（キャンセル待ちから繰り上がりました）`,
        post,
      )
    case 'event_time_changed':
      return aboutEvent(`${subject}の日時が変わりました`, post)
    case 'event_place_changed':
      return aboutEvent(`${subject}の場所が変わりました`, post)
    case 'event_canceled':
      return aboutEvent(`${subject}は中止になりました`, post)
    case 'event_application_revoked':
      return aboutEvent(
        `${subject}の申し込みが取り消されました（グループがメンバー限定になったため）`,
        null,
      )
    case 'group_join_requested':
      return byPerson(`${name}さんが${subject}への参加を申請しました`, group && `${group}/settings`)
    case 'group_join_approved':
      return aboutGroup(`${subject}への参加が承認されました`, group)
    case 'group_deleted':
      return aboutGroup(`${subject}は削除されました`, null)
  }
}
