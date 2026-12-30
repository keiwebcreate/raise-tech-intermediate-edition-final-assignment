import { describe, expect, it } from 'vitest'

import { canSeeMembers, doneMessage, groupAction, statusLabel } from '../groupStatus'
import { group } from './fixtures'

describe('立場で変わること（groupStatus）', () => {
  it.each([
    ['open', null, 'join'],
    ['open', 'pending', 'withdraw'],
    ['open', 'member', 'leave'],
    ['open', 'owner', 'settings'],
    ['approval', null, 'request'],
    ['approval', 'pending', 'withdraw'],
    ['approval', 'member', 'leave'],
    ['approval', 'owner', 'settings'],
  ] as const)('groupAction：%s × %s は %s', (joinPolicy, myStatus, action) => {
    expect(groupAction(group({ joinPolicy, myStatus }))).toBe(action)
  })

  it.each([
    ['open', null, true],
    ['open', 'pending', true],
    ['open', 'member', true],
    ['open', 'owner', true],
    ['approval', null, false],
    ['approval', 'pending', false],
    ['approval', 'member', true],
    ['approval', 'owner', true],
  ] as const)('canSeeMembers：%s × %s は %s', (joinPolicy, myStatus, visible) => {
    expect(canSeeMembers(group({ joinPolicy, myStatus }))).toBe(visible)
  })

  it.each([
    ['owner', '管理者'],
    ['member', 'メンバー'],
    ['pending', '承認待ち'],
    [null, ''],
  ] as const)('statusLabel：%s は「%s」', (myStatus, label) => {
    expect(statusLabel(group({ myStatus }))).toBe(label)
  })

  it.each([
    ['join', 'member', '参加しました'],
    ['join', 'pending', '参加を申請しました'],
    ['join', 'owner', ''],
    ['request', 'pending', '参加を申請しました'],
    ['request', 'member', '参加しました'],
    ['request', 'owner', ''],
    // 取り下げと退会は、返事の myStatus が同じ null なので、押したボタンで決まる
    ['withdraw', null, '申請を取り下げました'],
    ['leave', null, 'グループを退会しました'],
  ] as const)('doneMessage：%s で返事が %s なら「%s」', (action, myStatus, message) => {
    expect(doneMessage(action, group({ myStatus }))).toBe(message)
  })
})
