import type { VueWrapper } from '@vue/test-utils'
import { expect, vi } from 'vitest'
import { api } from '@/shared/api/client'

// 画面のAPIは既存の各specのモックを使い、リポストの通信だけここで差し替える。
// 未作成のrepostsApiを画面specからimportしないので、既存のテストも収集できる。
export function mockRepostRequests() {
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { reposted: true, repostCount: 3 } })
  const remove = vi
    .spyOn(api, 'delete')
    .mockResolvedValue({ data: { reposted: false, repostCount: 2 } })
  const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { items: [], nextCursor: null } })
  return { put, remove, get }
}

export function repostState(wrapper: Pick<VueWrapper, 'findAll'>) {
  return wrapper.findAll('[data-test="repost"]').map((button) => ({
    pressed: button.attributes('aria-pressed'),
    green: button.classes().includes('text-success'),
  }))
}

export function expectReposts(
  wrapper: Pick<VueWrapper, 'findAll'>,
  count: number,
  pressed: boolean,
  rows = 1,
) {
  expect(repostState(wrapper)).toEqual(
    Array.from({ length: rows }, () => ({ pressed: String(pressed), green: pressed })),
  )
  expect(wrapper.findAll('[data-test="repost-count"]').map((button) => button.text())).toEqual(
    count === 0 ? [] : Array.from({ length: rows }, () => String(count)),
  )
}
