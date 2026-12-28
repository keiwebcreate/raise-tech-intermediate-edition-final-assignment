import { describe, expect, it } from 'vitest'

import type { NotificationType } from '../notificationsApi'
import { notificationView } from '../notificationView'
import { notification } from './fixtures'

const rows: [NotificationType, string, string | null, 'person' | 'event' | 'group'][] = [
  ['post_liked', 'はなこさんがあなたの投稿にいいねしました', '/posts/7', 'person'],
  ['comment_liked', 'はなこさんがあなたのコメントにいいねしました', '/posts/7', 'person'],
  ['post_commented', 'はなこさんがあなたの投稿にコメントしました', '/posts/7', 'person'],
  ['comment_replied', 'はなこさんがあなたのコメントに返信しました', '/posts/7', 'person'],
  ['followed', 'はなこさんにフォローされました', '/users/hanako', 'person'],
  ['post_reposted', 'はなこさんがあなたの投稿をリポストしました', '/posts/7', 'person'],
  ['event_applied', 'はなこさんが『読書会』に申し込みました', '/posts/7', 'person'],
  [
    'event_waitlisted',
    'はなこさんが『読書会』のキャンセル待ちに申し込みました',
    '/posts/7',
    'person',
  ],
  [
    'event_participation_canceled',
    'はなこさんが『読書会』の参加を取り消しました',
    '/posts/7',
    'person',
  ],
  [
    'event_promoted',
    '『読書会』の参加が決まりました（キャンセル待ちから繰り上がりました）',
    '/posts/7',
    'event',
  ],
  ['event_time_changed', '『読書会』の日時が変わりました', '/posts/7', 'event'],
  ['event_place_changed', '『読書会』の場所が変わりました', '/posts/7', 'event'],
  ['event_canceled', '『読書会』は中止になりました', '/posts/7', 'event'],
  [
    'event_application_revoked',
    '『読書会』の申し込みが取り消されました（グループがメンバー限定になったため）',
    null,
    'event',
  ],
  [
    'group_join_requested',
    'はなこさんが『読書会』への参加を申請しました',
    '/groups/5/settings',
    'person',
  ],
  ['group_join_approved', '『読書会』への参加が承認されました', '/groups/5', 'group'],
  ['group_deleted', '『読書会』は削除されました', null, 'group'],
]

describe('notificationView', () => {
  it.each(rows)('%s の文・行き先・印', (type, text, to, mark) => {
    expect(notificationView(notification({ type }))).toEqual({ text, to, mark })
  })

  it.each(rows.filter(([, , to]) => to?.startsWith('/posts/')))(
    '%s は postId がなければリンクなし',
    (type, text, _to, mark) => {
      expect(notificationView(notification({ type, postId: null }))).toEqual({
        text,
        to: null,
        mark,
      })
    },
  )

  it.each(['group_join_requested', 'group_join_approved'] as const)(
    '%s は groupId がなければリンクなし',
    (type) => {
      expect(notificationView(notification({ type, groupId: null })).to).toBeNull()
    },
  )

  it.each(rows.filter(([, , to]) => to?.startsWith('/groups/') || to?.startsWith('/users/')))(
    '%s の行き先は postId に関係しない',
    (type, _text, to) => {
      expect(notificationView(notification({ type, postId: null })).to).toBe(to)
    },
  )

  it.each(rows.filter(([, , , mark]) => mark === 'person'))(
    '%s でした人がなければ「だれか」',
    (type, text, to) => {
      expect(notificationView(notification({ type, actor: null }))).toEqual({
        text: text.replace('はなこ', 'だれか'),
        to: type === 'followed' ? null : to,
        mark: 'person',
      })
    },
  )

  it.each(rows.filter(([, text]) => text.includes('『読書会』')))(
    '%s の題名が null なら空文字',
    (type, text) => {
      expect(notificationView(notification({ type, subjectText: null })).text).toBe(
        text.replace('読書会', ''),
      )
    },
  )

  it.each(rows.filter(([, text]) => text.includes('あなたの投稿')))(
    '%s の記事の文言',
    (type, text) => {
      expect(notificationView(notification({ type, isArticle: true })).text).toBe(
        text.replace('あなたの投稿', 'あなたの記事'),
      )
    },
  )

  it.each(['comment_liked', 'comment_replied'] as const)('%s は記事でもコメントのまま', (type) => {
    expect(notificationView(notification({ type, isArticle: true })).text).toBe(
      notificationView(notification({ type })).text,
    )
  })
})
