import { describe, expect, it } from 'vitest'

import { safeRedirect } from '@/features/auth/redirect'

describe('safeRedirect', () => {
  it.each(['/', '/?x=1', '/posts/3', '/search?q=a#top'])(
    'アプリの中の %s はそのまま使う',
    (path) => {
      expect(safeRedirect(path)).toBe(path)
    },
  )

  it.each([
    undefined,
    null,
    ['/posts/3'],
    '',
    'posts/3',
    'https://example.com/',
    '//example.com/',
    '/\\example.com/',
    '/\\/example.com',
    '/\t/example.com',
    '/\n/example.com',
  ])('ほかのサイトへ行けるかもしれない %j は / にする', (value) => {
    expect(safeRedirect(value)).toBe('/')
  })

  it.each(['/login', '/signup', '/login?redirect=/', '/signup#a'])(
    'ログイン・新規登録の画面 %s へは戻さない',
    (path) => {
      expect(safeRedirect(path)).toBe('/')
    },
  )
})
