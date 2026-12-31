import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'

import * as postsApi from '@/features/posts/postsApi'
import { useImageAttachments } from '@/features/posts/useImageAttachments'
import { deferred } from './postPlaceHelpers'

vi.mock('@/features/posts/postsApi')

const picture = (name: string) => new File(['image'], `${name}.png`, { type: 'image/png' })
const uploaded = { key: 'tmp/1/a.png', url: 'https://s3.example/tmp/1/a.png' }

// 画面の部品の代わりに、effectScope の中で使う。stop が、部品がなくなること
function start() {
  const scope = effectScope()
  const state = scope.run(() => useImageAttachments())!
  return { scope, state }
}

describe('useImageAttachments（付ける画像の状態）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(postsApi.uploadImage).mockResolvedValue(uploaded)
  })

  // 入力欄が消えたあとに、ファイルの選択が届くことがある（#143）
  it('部品がなくなったあとの add は、画像を送らない', async () => {
    const { scope, state } = start()
    scope.stop()

    await state.add([picture('a')])

    expect(postsApi.uploadImage).not.toHaveBeenCalled()
    expect(state.images.value).toEqual([])
  })

  it('送っている間に部品がなくなったら、次の画像は送らない', async () => {
    const first = deferred<{ key: string; url: string }>()
    vi.mocked(postsApi.uploadImage).mockReturnValueOnce(first.promise)
    const { scope, state } = start()
    const added = state.add([picture('a'), picture('b')])

    scope.stop()
    first.resolve(uploaded)
    await added

    expect(postsApi.uploadImage).toHaveBeenCalledTimes(1)
    expect(state.images.value).toEqual([])
  })
})
