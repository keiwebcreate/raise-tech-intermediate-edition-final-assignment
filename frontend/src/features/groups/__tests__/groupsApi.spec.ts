import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { api, identifyUser } from '@/shared/api/client'
import {
  approveRequest,
  createGroup,
  deleteGroup,
  exploreGroups,
  fetchGroup,
  fetchPostableGroups,
  fetchGroupMembers,
  fetchJoinedGroups,
  fetchJoinRequests,
  joinGroup,
  leaveGroup,
  rejectRequest,
  removeGroupMember,
  updateGroup,
} from '../groupsApi'
import { group, joinRequest, member } from './fixtures'

// 実際に送られる形（メソッド・パス・問い合わせ・本文）を、通信の手前で受け取って確かめる
type Sent = { method: string; path: string; query: Record<string, string>; body: unknown }
let sent: Sent[] = []
let reply: unknown
const originalAdapter = api.defaults.adapter

describe('グループの API（group.md 7章）', () => {
  beforeEach(() => {
    sent = []
    reply = group()
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      const url = new URL(api.getUri(config), 'http://localhost')
      sent.push({
        method: config.method ?? '',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      })
      return { data: reply, status: 200, statusText: 'OK', headers: {}, config }
    }
  })
  afterEach(() => {
    api.defaults.adapter = originalAdapter
    identifyUser(() => null)
  })

  it.each([true, false, undefined])(
    'fetchGroup の verifyUser=%s を通信に渡す',
    async (verifyUser) => {
      identifyUser(() => 7)
      let header: unknown
      api.defaults.adapter = async (config) => {
        header = config.headers.get('X-User-Id')
        return { data: group(), status: 200, statusText: 'OK', headers: {}, config }
      }
      await expect(fetchGroup(5, { verifyUser })).resolves.toEqual(group())
      expect(header).toBe(verifyUser ? '7' : undefined)
    },
  )

  const request = (method: string, path: string, query: Record<string, string> = {}) => ({
    method,
    path,
    query,
    body: undefined,
  })

  it.each([{ items: [] }, { items: [{ id: 5, name: 'SF 読書会', joinPolicy: 'open' }] }])(
    'fetchPostableGroups は GET /groups/postable の items を返す（$items）',
    async ({ items }) => {
      reply = { items }
      await expect(fetchPostableGroups()).resolves.toEqual(items)
      expect(sent).toEqual([request('get', '/api/groups/postable')])
    },
  )

  it.each([
    ['cursor がなければ tab だけ', null, { tab: 'joined' }],
    ['続きは cursor を足す', 'next', { tab: 'joined', cursor: 'next' }],
  ] as [string, string | null, Record<string, string>][])(
    'fetchJoinedGroups：%s',
    async (_name, cursor, query) => {
      reply = { items: [group()], nextCursor: null }

      await expect(fetchJoinedGroups(cursor)).resolves.toEqual(reply)

      expect(sent).toEqual([request('get', '/api/groups', query)])
    },
  )

  it.each([
    ['言葉が空で cursor もなければ tab だけ', '', null, { tab: 'explore' }],
    ['言葉があれば q を足す', 'SF', null, { tab: 'explore', q: 'SF' }],
    ['言葉の続き', 'SF', 'next', { tab: 'explore', q: 'SF', cursor: 'next' }],
    ['言葉が空の続き', '', 'next', { tab: 'explore', cursor: 'next' }],
  ] as [string, string, string | null, Record<string, string>][])(
    'exploreGroups：%s',
    async (_name, q, cursor, query) => {
      reply = { items: [group()], nextCursor: null }

      await expect(exploreGroups(q, cursor)).resolves.toEqual(reply)

      expect(sent).toEqual([request('get', '/api/groups', query)])
    },
  )

  it('fetchGroup は GET /groups/{id}', async () => {
    await expect(fetchGroup(5)).resolves.toEqual(group())

    expect(sent).toEqual([request('get', '/api/groups/5')])
  })

  it.each([
    ['説明あり', { name: 'SF 読書会', description: '説明', joinPolicy: 'approval' as const }],
    ['説明なし', { name: 'SF 読書会', joinPolicy: 'open' as const }],
  ])('createGroup は POST /groups（%s）', async (_name, input) => {
    await expect(createGroup(input)).resolves.toEqual(group())

    expect(sent).toEqual([{ method: 'post', path: '/api/groups', query: {}, body: input }])
  })

  it.each([
    ['joinGroup', joinGroup, 'put'],
    ['leaveGroup', leaveGroup, 'delete'],
  ])('%s は /groups/{id}/membership を呼び、Group を返す', async (_name, call, method) => {
    await expect(call(5)).resolves.toEqual(group())

    expect(sent).toEqual([request(method, '/api/groups/5/membership')])
  })

  it.each([
    ['fetchGroupMembers', fetchGroupMembers, 'members', member()],
    ['fetchJoinRequests', fetchJoinRequests, 'requests', joinRequest()],
  ] as const)(
    '%s は /groups/{id}/%s を呼び、続きのときだけ cursor を送る',
    async (_name, call, segment, item) => {
      reply = { items: [item], nextCursor: 'next' }

      await expect(call(5, null)).resolves.toEqual(reply)
      await call(5, 'next')

      expect(sent).toEqual([
        request('get', `/api/groups/5/${segment}`),
        request('get', `/api/groups/5/${segment}`, { cursor: 'next' }),
      ])
    },
  )

  it('approveRequest は PUT /groups/{id}/members/{username} で、GroupMember を返す', async () => {
    reply = member()

    await expect(approveRequest(5, 'hanako')).resolves.toEqual(member())

    expect(sent).toEqual([request('put', '/api/groups/5/members/hanako')])
  })

  it('rejectRequest は DELETE /groups/{id}/requests/{username}', async () => {
    reply = ''

    await rejectRequest(5, 'hanako')

    expect(sent).toEqual([request('delete', '/api/groups/5/requests/hanako')])
  })

  it('ユーザー名は encodeURIComponent を通して URL に入れる', async () => {
    await approveRequest(5, 'a/b?c')
    await rejectRequest(5, 'a/b?c')

    expect(sent.map((item) => item.path)).toEqual([
      '/api/groups/5/members/a%2Fb%3Fc',
      '/api/groups/5/requests/a%2Fb%3Fc',
    ])
  })

  describe('管理者の操作（#114）', () => {
    it.each([
      ['名前だけ', { name: '新しい名前' }],
      ['説明を消す（null を送る）', { description: null }],
      ['参加方法だけ', { joinPolicy: 'approval' as const }],
      ['全部', { name: '新しい名前', description: '1行目\n2行目', joinPolicy: 'open' as const }],
    ])('updateGroup は PATCH /groups/{id} に、渡した項目だけを送る（%s）', async (_name, patch) => {
      await expect(updateGroup(5, patch)).resolves.toEqual(group())

      expect(sent).toStrictEqual([
        { method: 'patch', path: '/api/groups/5', query: {}, body: patch },
      ])
    })

    it('deleteGroup は DELETE /groups/{id}', async () => {
      reply = ''

      await expect(deleteGroup(5)).resolves.toBeUndefined()

      expect(sent).toEqual([request('delete', '/api/groups/5')])
    })

    it.each([
      ['hanako', 'hanako'],
      ['Hana_Ko99', 'Hana_Ko99'],
      ['a/b?c#d', 'a%2Fb%3Fc%23d'],
    ])('removeGroupMember：ユーザー名 %s を URL に入れて DELETE', async (username, encoded) => {
      reply = ''

      await expect(removeGroupMember(5, username)).resolves.toBeUndefined()

      expect(sent).toEqual([request('delete', `/api/groups/5/members/${encoded}`)])
    })
  })
})
