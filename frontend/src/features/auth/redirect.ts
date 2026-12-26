// ログインのあとに戻る先（?redirect=）。ほかのサイトへ飛ばされないように、アプリの中の URL だけ使う
export function safeRedirect(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/'
  // ブラウザは \ を / と読み、タブや改行を消してから URL を読むので、混じっていたら使わない
  if (/[\\\p{Cc}]/u.test(value)) return '/'
  const path = value.split(/[?#]/)[0]
  return path === '/login' || path === '/signup' ? '/' : value
}
