import { displayNameError } from '@/features/auth/validation'
import { countCharacters, trimContent } from '@/shared/text'

// プロフィールの入力の決まり（profile.md 3.2・5章）。サーバー（app/models/user.rb）と同じにする
export const DISPLAY_NAME_MAX_LENGTH = 50
export const BIO_MAX_LENGTH = 160

export type ProfileForm = { displayName: string; bio: string }

// 画面に出す文字数（前後の空白を除いて数える）
export function profileLength(value: string): number {
  return countCharacters(trimContent(value))
}

export function validateProfile({ displayName, bio }: ProfileForm) {
  const errors: Partial<Record<keyof ProfileForm, string>> = {}
  const nameError = displayNameError(displayName)
  if (nameError) errors.displayName = nameError
  if (profileLength(bio) > BIO_MAX_LENGTH) {
    errors.bio = `自己紹介は${BIO_MAX_LENGTH}文字以内で入力してください`
  }
  return errors
}
