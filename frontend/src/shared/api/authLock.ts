// ログインの更新とログアウトを、同じブラウザのタブどうしでも1つずつにする（Web Locks）。
// 2つのタブが同じリフレッシュトークンを同時に送ると、サーバーが使い回しとみなして全部ログアウトするため。
// 鍵は重ねて取れないので、task の中でもう一度呼ばない
export function withAuthLock<T>(task: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return task()
  return navigator.locks.request('hontomo-auth', task)
}
