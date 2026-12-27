import { user } from '../../follows/__tests__/fixtures'
import type { Group, GroupJoinRequest, GroupMember } from '../groupsApi'

export function group(values: Partial<Group> = {}): Group {
  return {
    id: 5,
    name: 'SF 読書会',
    description: 'SF 好きの集まり',
    joinPolicy: 'open',
    memberCount: 24,
    owner: { id: 3, username: 'suzu', displayName: '鈴木', iconUrl: null },
    myStatus: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...values,
  }
}

export function member(values: Partial<GroupMember> = {}): GroupMember {
  return { user: user(), joinedAt: '2026-12-02T00:00:00.000Z', isOwner: false, ...values }
}

export function joinRequest(values: Partial<GroupJoinRequest> = {}): GroupJoinRequest {
  return { user: user(), requestedAt: '2026-12-03T00:00:00.000Z', ...values }
}
