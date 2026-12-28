import type { NotificationItem } from '../notificationsApi'

export function notification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: 30,
    type: 'post_liked',
    actor: { id: 2, username: 'hanako', displayName: 'はなこ', iconUrl: null },
    subjectText: '読書会',
    excerpt: null,
    postId: 7,
    commentId: null,
    groupId: 5,
    isArticle: false,
    readAt: null,
    createdAt: '2026-12-28T02:00:00.000Z',
    ...overrides,
  }
}

// 返事の到着順を、時計や待ち時間によらずテストから決める。
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
