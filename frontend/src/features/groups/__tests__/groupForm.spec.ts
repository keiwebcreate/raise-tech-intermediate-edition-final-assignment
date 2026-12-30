import { describe, expect, it } from 'vitest'

import {
  emptyGroupFields,
  groupFields,
  toGroupInput,
  toGroupPatch,
  validateGroup,
  type GroupFields,
} from '../groupForm'
import { group } from './fixtures'

const fields = (values: Partial<GroupFields> = {}): GroupFields => ({
  name: 'SF 読書会',
  description: '',
  joinPolicy: 'open',
  ...values,
})

const REQUIRED = 'グループ名を入力してください'
const NAME_TOO_LONG = 'グループ名は50文字以内で入力してください'
const FORBIDDEN = 'グループ名に使えない文字が含まれています'
const DESCRIPTION_TOO_LONG = '説明は500文字以内で入力してください'

describe('グループの入力の決まり（groupForm）', () => {
  it('はじめの値は、名前と説明が空で、参加方法は「誰でも入れる」', () => {
    expect(emptyGroupFields()).toEqual({ name: '', description: '', joinPolicy: 'open' })
  })

  it.each([
    ['1文字', 'あ'],
    ['50文字', 'あ'.repeat(50)],
    ['絵文字50文字（絵文字も1文字）', '🍎'.repeat(50)],
    ['前後の空白は数えない', `　 ${'あ'.repeat(50)} \n`],
    ['途中の空白', 'SF 　読書会'],
  ])('名前は通る：%s', (_name, name) => {
    expect(validateGroup(fields({ name }))).toEqual({})
  })

  it.each([
    ['空', '', REQUIRED],
    ['空白だけ', ' 　 ', REQUIRED],
    ['改行だけ', '\n\n', REQUIRED],
    ['U+3164（ハングルの詰め物）だけ', '\u3164', REQUIRED],
    ['U+200B だけ', '\u200B', REQUIRED],
    ['51文字', 'あ'.repeat(51), NAME_TOO_LONG],
    ['絵文字51文字', '🍎'.repeat(51), NAME_TOO_LONG],
    ['途中の改行', 'SF\n読書会', FORBIDDEN],
    ['途中のタブ', 'SF\t読書会', FORBIDDEN],
    ['途中の NUL', 'SF\u0000読書会', FORBIDDEN],
    ['途中の行区切り（U+2028）', 'SF\u2028読書会', FORBIDDEN],
    ['途中の段落区切り（U+2029）', 'SF\u2029読書会', FORBIDDEN],
    ['長すぎて改行もある（長さが先）', `${'あ'.repeat(50)}\nあ`, NAME_TOO_LONG],
  ])('名前を断る：%s', (_name, name, message) => {
    expect(validateGroup(fields({ name }))).toEqual({ name: message })
  })

  it.each([
    ['空', ''],
    ['500文字', 'あ'.repeat(500)],
    ['絵文字500文字', '🍎'.repeat(500)],
    ['前後の空白は数えない', `\n ${'あ'.repeat(500)}　\n`],
    ['途中の改行', '1行目\n\n2行目'],
  ])('説明は通る：%s', (_name, description) => {
    expect(validateGroup(fields({ description }))).toEqual({})
  })

  it.each([
    ['501文字', 'あ'.repeat(501)],
    ['絵文字501文字', '🍎'.repeat(501)],
  ])('説明を断る：%s', (_name, description) => {
    expect(validateGroup(fields({ description }))).toEqual({ description: DESCRIPTION_TOO_LONG })
  })

  it('誤りは、名前 → 説明の順に入れる', () => {
    const errors = validateGroup(fields({ name: '', description: 'あ'.repeat(501) }))

    expect(Object.keys(errors)).toEqual(['name', 'description'])
    expect(errors).toEqual({ name: REQUIRED, description: DESCRIPTION_TOO_LONG })
  })

  it('送る値は、名前と説明の前後の空白と改行を取る（途中の改行は残す）', () => {
    const input = toGroupInput(
      fields({ name: '　SF 読書会 ', description: '\n1行目\n2行目\n ', joinPolicy: 'approval' }),
    )

    expect(input).toStrictEqual({
      name: 'SF 読書会',
      description: '1行目\n2行目',
      joinPolicy: 'approval',
    })
  })

  it.each([
    ['空', ''],
    ['空白と改行だけ', ' 　\n '],
  ])('説明が%sなら、キーを入れない', (_name, description) => {
    expect(toGroupInput(fields({ description }))).toStrictEqual({
      name: 'SF 読書会',
      joinPolicy: 'open',
    })
  })

  describe('今のグループを直すとき（#114）', () => {
    const before = group({ description: '1行目\n2行目' })
    const same = { name: 'SF 読書会', description: '1行目\n2行目', joinPolicy: 'open' } as const

    it('groupFields は、今の名前・説明・参加方法を欄の値にする', () => {
      expect(groupFields(group({ description: '説明', joinPolicy: 'approval' }))).toStrictEqual({
        name: 'SF 読書会',
        description: '説明',
        joinPolicy: 'approval',
      })
    })

    it('groupFields は、説明の null を空の文字にする', () => {
      expect(groupFields(group({ description: null })).description).toBe('')
    })

    it.each([
      ['名前', { name: '新しい名前' }, { name: '新しい名前' }],
      ['説明', { description: '新しい説明' }, { description: '新しい説明' }],
      ['参加方法', { joinPolicy: 'approval' as const }, { joinPolicy: 'approval' }],
      [
        '全部',
        { name: '新しい名前', description: '新しい説明', joinPolicy: 'approval' as const },
        { name: '新しい名前', description: '新しい説明', joinPolicy: 'approval' },
      ],
      [
        '前後の空白は取ってから送る',
        { name: '　新しい名前 ', description: '\n新しい\n説明 \n' },
        { name: '新しい名前', description: '新しい\n説明' },
      ],
      ['説明を空にする', { description: '' }, { description: null }],
      ['説明を空白と改行だけにする', { description: ' 　\n ' }, { description: null }],
    ])('toGroupPatch は変わった項目だけ：%s', (_name, changes, patch) => {
      expect(toGroupPatch(before, { ...same, ...changes })).toStrictEqual(patch)
    })

    it.each([
      ['何も変えない', {}],
      ['前後の空白だけの違い', { name: '　SF 読書会 ', description: '\n1行目\n2行目　\n' }],
    ])('toGroupPatch は {}：%s', (_name, changes) => {
      expect(toGroupPatch(before, { ...same, ...changes })).toStrictEqual({})
    })

    it.each(['', ' 　\n'])('説明がないグループで、欄が %j のままなら {}', (description) => {
      const empty = group({ description: null })
      const unchanged = { name: empty.name, description, joinPolicy: empty.joinPolicy }

      expect(toGroupPatch(empty, unchanged)).toStrictEqual({})
    })
  })
})
