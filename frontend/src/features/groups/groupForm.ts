// グループを作るときの入力の決まり（docs/features/group.md 3章・5章）。サーバー（app/models/group.rb）と同じにする
import {
  countCharacters,
  hasVisibleCharacter,
  NAME_FORBIDDEN_CHARACTERS,
  trimContent,
} from '@/shared/text'
import type { GroupInput, JoinPolicy } from './groupsApi'

export const NAME_MAX_LENGTH = 50
export const DESCRIPTION_MAX_LENGTH = 500

export type GroupFields = { name: string; description: string; joinPolicy: JoinPolicy }

export function emptyGroupFields(): GroupFields {
  return { name: '', description: '', joinPolicy: 'open' }
}

function nameError(value: string) {
  const name = trimContent(value)
  if (!hasVisibleCharacter(name)) return 'グループ名を入力してください'
  if (countCharacters(name) > NAME_MAX_LENGTH) return 'グループ名は50文字以内で入力してください'
  if (NAME_FORBIDDEN_CHARACTERS.test(name)) return 'グループ名に使えない文字が含まれています'
}

// 項目は画面の順に入れる（最初の誤りの欄へフォーカスするため）
export function validateGroup(fields: GroupFields): Record<string, string> {
  const errors: Record<string, string> = {}
  const name = nameError(fields.name)
  if (name) errors.name = name
  if (countCharacters(trimContent(fields.description)) > DESCRIPTION_MAX_LENGTH) {
    errors.description = '説明は500文字以内で入力してください'
  }
  return errors
}

// validateGroup が {} のときだけ呼ぶ
export function toGroupInput(fields: GroupFields): GroupInput {
  const description = trimContent(fields.description)
  return {
    name: trimContent(fields.name),
    ...(description && { description }),
    joinPolicy: fields.joinPolicy,
  }
}
