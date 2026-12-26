import { afterEach, describe, expect, it, vi } from 'vitest'

import { withAuthLock } from '@/shared/api/authLock'

describe('withAuthLock', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('Web Locks があれば、同じ名前の鍵を取ってから実行する', async () => {
    const request = vi.fn<(name: string, task: () => Promise<string>) => Promise<string>>(
      (_name, task) => task(),
    )
    vi.stubGlobal('navigator', { locks: { request } })

    await expect(withAuthLock(async () => 'done')).resolves.toBe('done')

    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0]?.[0]).toBe('hontomo-auth')
  })

  it('Web Locks が使えない環境では、そのまま実行する', async () => {
    vi.stubGlobal('navigator', {})

    await expect(withAuthLock(async () => 'done')).resolves.toBe('done')
  })
})
