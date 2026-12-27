import { describe, expect, it } from 'vitest'

import {
  displayNameError,
  validateLogin,
  validateSignup,
  type SignupForm,
} from '@/features/auth/validation'

describe('表示名に見える文字があること', () => {
  it.each(['', '\u3164', '\u200B', '\u2800', '　\u3164 \u200B\u2800'])(
    '見えない文字だけの %o は断る',
    (name) => expect(displayNameError(name)).toBe('表示名を入力してください'),
  )
  it.each(['👨‍👩‍👧', '❤️', 'あ\u200B'])('見える文字のある %o は通る', (name) => {
    expect(displayNameError(name)).toBeUndefined()
  })
  it('NUL だけは使えない文字の文言にする', () => {
    expect(displayNameError('\u0000')).toBe('表示名に使えない文字が含まれています')
  })
})

const EMAIL = 'メールアドレスの形式で入力してください'
const PASSWORD = 'パスワードは8〜64文字の半角英数字・記号で入力してください'
const USERNAME = 'ユーザー名は3〜15文字の半角英数字と _ で入力してください'

const valid: SignupForm = {
  email: 'taro@example.com',
  username: 'taro_1',
  displayName: 'たろう',
  password: 'password1',
  passwordConfirmation: 'password1',
}

// 1項目だけ変えて、その項目の文言を見る（パスワードは確認の欄もそろえる）
function errorFor(field: keyof SignupForm, value: string) {
  const form = { ...valid, [field]: value }
  if (field === 'password') form.passwordConfirmation = value
  return validateSignup(form)[field]
}

describe('validateSignup', () => {
  it('正しい入力なら、誤りはない', () => {
    expect(validateSignup(valid)).toEqual({})
  })

  it.each([
    'a@example.co',
    '  TARO@Example.COM  ',
    'a.b+c@sub.example.jp',
    `${'a'.repeat(242)}@example.com`,
  ])('メールアドレス %s は通る', (value) => {
    expect(errorFor('email', value)).toBeUndefined()
  })

  it.each([
    '',
    'taro',
    'taro@example',
    'ｔａｒｏ@example.com',
    'たろう@example.com',
    'a b@example.com',
    `${'a'.repeat(243)}@example.com`,
  ])('メールアドレス %s は断る', (value) => {
    expect(errorFor('email', value)).toBe(EMAIL)
  })

  it.each(['abc', 'A_1', 'a'.repeat(15)])('ユーザー名 %s は通る', (value) => {
    expect(errorFor('username', value)).toBeUndefined()
  })

  it.each(['', 'ab', 'a'.repeat(16), 'a-b', ' abc', 'ａｂｃ'])(
    'ユーザー名「%s」は断る',
    (value) => {
      expect(errorFor('username', value)).toBe(USERNAME)
    },
  )

  it.each(['a'.repeat(8), 'a'.repeat(64), '!"#$%&\'~'])('パスワード %s は通る', (value) => {
    expect(errorFor('password', value)).toBeUndefined()
  })

  it.each(['', 'a'.repeat(7), 'a'.repeat(65), 'pass word', 'パスワードパスワード'])(
    'パスワード「%s」は断る',
    (value) => {
      expect(errorFor('password', value)).toBe(PASSWORD)
    },
  )

  it('確認のパスワードが違えば断る', () => {
    expect(errorFor('passwordConfirmation', 'password2')).toBe('パスワードが一致しません')
  })

  it.each(['あ', '😀'.repeat(50), '👨‍👩‍👧', `  ${'あ'.repeat(50)}　`])('表示名 %s は通る', (value) => {
    expect(errorFor('displayName', value)).toBeUndefined()
  })

  it.each([
    ['', '表示名を入力してください'],
    ['　 　', '表示名を入力してください'],
    ['あ'.repeat(51), '表示名は50文字以内で入力してください'],
    ['た\nろう', '表示名に使えない文字が含まれています'],
    ['た\u0000ろう', '表示名に使えない文字が含まれています'],
    ['た\u2028ろう', '表示名に使えない文字が含まれています'],
  ])('表示名 %j は「%s」', (value, message) => {
    expect(errorFor('displayName', value)).toBe(message)
  })
})

describe('validateLogin', () => {
  it('形式の正しいメールアドレスと、空でないパスワードなら通る', () => {
    expect(validateLogin({ email: ' A@Example.com ', password: 'x' })).toEqual({})
  })

  it('空のままでは送らない', () => {
    expect(validateLogin({ email: '', password: '' })).toEqual({
      email: EMAIL,
      password: PASSWORD,
    })
  })
})
