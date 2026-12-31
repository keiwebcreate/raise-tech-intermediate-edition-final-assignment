import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadImage } from '@/features/posts/postsApi'
import { deferred } from '@/features/posts/__tests__/postPlaceHelpers'
import { newBlock, type DraftBlock } from '../articleForm'
import { createImageSlot, fillImageSlot } from '../imageSlot'
import { useArticleBlocks } from '../useArticleBlocks'
import { draftBlocks, imageFile } from './fixtures'

vi.mock('@/features/posts/postsApi')

describe('記事のブロックの操作', () => {
  beforeEach(() => vi.resetAllMocks())
  it.each([0, 2, 5])('%i 番目に足して元の ID と並びを保つ', (index) => {
    const initial = draftBlocks()
    const expected = [...initial]
    const form = useArticleBlocks(initial)
    const added = newBlock('paragraph')
    form.add(added, index)
    expected.splice(index, 0, added)
    expect(form.blocks.value.map((b: DraftBlock) => b.id)).toEqual(
      expected.map((b: DraftBlock) => b.id),
    )
  })
  it('100個で全部、画像10個で画像だけ足せない', () => {
    const form = useArticleBlocks(Array.from({ length: 99 }, () => newBlock('paragraph')))
    form.add(newBlock('quote'), 99)
    expect(form.full.value).toBe(true)
    form.add(newBlock('paragraph'), 100)
    expect(form.blocks.value).toHaveLength(100)
    const images = useArticleBlocks(Array.from({ length: 10 }, () => newBlock('image')))
    expect(images.imagesFull.value).toBe(true)
    images.add(newBlock('image'), 10)
    expect(images.blocks.value).toHaveLength(10)
    images.add(newBlock('paragraph'), 10)
    expect(images.blocks.value).toHaveLength(11)
  })
  it('端を越えて動かさず、途中なら ID で入れ替える', () => {
    const form = useArticleBlocks(draftBlocks())
    form.move(11, -1)
    form.move(15, 1)
    expect(form.blocks.value.map((b: DraftBlock) => b.id)).toEqual([11, 12, 13, 14, 15])
    form.move(12, 1)
    expect(form.blocks.value.map((b: DraftBlock) => b.id)).toEqual([11, 13, 12, 14, 15])
  })
  it.each([0, 2, 4])('はじめ・中・終わり（%i）で消し、元の場所へ戻す', (index) => {
    const initial = draftBlocks()
    const removed = initial[index]!
    const form = useArticleBlocks(initial)
    form.remove(removed.id)
    expect(form.removed.value).toMatchObject({ index, block: removed })
    expect(form.blocks.value.map((b: DraftBlock) => b.id)).not.toContain(removed.id)
    form.restore()
    expect(form.blocks.value.map((b: DraftBlock) => b.id)).toEqual([11, 12, 13, 14, 15])
    expect(form.removed.value).toBeNull()
  })
  it.each(['add', 'move', 'remove'] as const)(
    '%s で前の元に戻すを消す。文字を打つだけなら残る',
    (action) => {
      const form = useArticleBlocks(draftBlocks())
      form.remove(12)
      const first = form.blocks.value[0]!
      if (first.type !== 'image') first.text = '書き直し'
      expect(form.removed.value?.block.id).toBe(12)
      if (action === 'add') form.add(newBlock('quote'), 0)
      if (action === 'move') form.move(13, -1)
      if (action === 'remove') form.remove(13)
      expect(form.removed.value?.block.id ?? null).toBe(action === 'remove' ? 13 : null)
    },
  )
  it('送信中の画像を移動・削除・復元しても同じ入れ物に返事が入る', async () => {
    const pending = deferred<{ key: string; url: string }>()
    vi.mocked(uploadImage).mockReturnValue(pending.promise)
    const slot = createImageSlot()
    const form = useArticleBlocks([
      { id: 1, type: 'image', slot, caption: '' },
      newBlock('paragraph'),
    ])
    const sending = fillImageSlot(slot, imageFile())
    form.move(1, 1)
    form.remove(1)
    form.restore()
    const uploaded = { key: 'temporary/finished', url: 'https://s3.example/finished' }
    pending.resolve(uploaded)
    await sending
    expect(form.blocks.value[1]).toMatchObject({
      id: 1,
      slot: { image: uploaded, uploading: false },
    })
  })
})
