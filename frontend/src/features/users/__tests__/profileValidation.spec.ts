import { describe, expect, it } from 'vitest'

import { validateProfile } from '../profileValidation'

// 決まりと文言は profile.md 3.2・5章。サーバー（app/models/user.rb）と同じ数え方にする
describe('プロフィールの入力の確かめ', () => {
  const check = (displayName: string, bio = '') => validateProfile({ displayName, bio })

  it('50文字の表示名と160文字の自己紹介は通る。絵文字も1文字、前後の空白は数えない', () => {
    expect(check(`　${'😀'.repeat(50)} `, `\n${'😀'.repeat(160)}\n`)).toEqual({})
  })

  it.each([
    ['空', '', '表示名を入力してください'],
    ['全角の空白だけ', '　　', '表示名を入力してください'],
    ['U+0085 だけ（サーバーは空白として取る）', '\u0085', '表示名を入力してください'],
    ['51文字', 'あ'.repeat(51), '表示名は50文字以内で入力してください'],
    ['途中の改行', 'た\nろう', '表示名に使えない文字が含まれています'],
  ])('表示名が%s', (_name, displayName, message) => {
    expect(check(displayName)).toEqual({ displayName: message })
  })

  it('161文字の自己紹介は断る。2つの誤りは、両方出す', () => {
    expect(check('', 'あ'.repeat(161))).toEqual({
      displayName: '表示名を入力してください',
      bio: '自己紹介は160文字以内で入力してください',
    })
  })
})
