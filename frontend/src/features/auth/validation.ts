import { countCharacters, hasVisibleCharacter, trimContent } from '@/shared/text'
import type { LoginInput, SignupInput } from './authApi'

// 入力の決まり（docs/features/authentication.md 3章・5章）。サーバー（app/models/user.rb）と同じにする
export type SignupForm = SignupInput & { passwordConfirmation: string }
export type FieldErrors<T> = Partial<Record<keyof T, string>>

const EMAIL_FORMAT =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/
const EMAIL_MAX_LENGTH = 254
const USERNAME_FORMAT = /^[a-z0-9_]{3,15}$/
const PASSWORD_FORMAT = /^[!-~]{8,64}$/ // 半角の英数字と記号（空白は含まない）
const DISPLAY_NAME_MAX_LENGTH = 50
const DISPLAY_NAME_FORBIDDEN = /[\p{Cc}\u2028\u2029]/u // 改行や NUL などの目に見えない文字

const EMAIL_MESSAGE = 'メールアドレスの形式で入力してください'
const PASSWORD_MESSAGE = 'パスワードは8〜64文字の半角英数字・記号で入力してください'

// サーバーは、前後の空白を取り、小文字にそろえてから確かめる
function isEmail(value: string) {
  const email = value.trim().toLowerCase()
  return email.length <= EMAIL_MAX_LENGTH && EMAIL_FORMAT.test(email)
}

// プロフィールの編集でも使う
export function displayNameError(value: string) {
  const name = trimContent(value)
  if (!hasVisibleCharacter(name)) return '表示名を入力してください'
  if (countCharacters(name) > DISPLAY_NAME_MAX_LENGTH) return '表示名は50文字以内で入力してください'
  if (DISPLAY_NAME_FORBIDDEN.test(name)) return '表示名に使えない文字が含まれています'
}

// ログインでは、パスワードの形は確かめない（空のまま送らないだけ）
export function validateLogin({ email, password }: LoginInput): FieldErrors<LoginInput> {
  const errors: FieldErrors<LoginInput> = {}
  if (!isEmail(email)) errors.email = EMAIL_MESSAGE
  if (password === '') errors.password = PASSWORD_MESSAGE
  return errors
}

// 項目は画面の順に入れる（最初の誤りの欄へフォーカスするため）
export function validateSignup(form: SignupForm): FieldErrors<SignupForm> {
  const errors: FieldErrors<SignupForm> = {}
  if (!isEmail(form.email)) errors.email = EMAIL_MESSAGE
  if (!USERNAME_FORMAT.test(form.username.toLowerCase())) {
    errors.username = 'ユーザー名は3〜15文字の半角英数字と _ で入力してください'
  }
  const displayName = displayNameError(form.displayName)
  if (displayName) errors.displayName = displayName
  if (!PASSWORD_FORMAT.test(form.password)) errors.password = PASSWORD_MESSAGE
  if (form.passwordConfirmation !== form.password) {
    errors.passwordConfirmation = 'パスワードが一致しません'
  }
  return errors
}
