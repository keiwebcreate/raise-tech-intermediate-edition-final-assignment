import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadImage } from '@/features/posts/postsApi'
import { deferred } from '@/features/posts/__tests__/postPlaceHelpers'
import { ApiError } from '@/shared/api/errors'
import { createImageSlot, fillImageSlot, clearImageSlot } from '../imageSlot'
import { imageFile } from './fixtures'

vi.mock('@/features/posts/postsApi')

describe('記事の画像の入れ物', () => {
  beforeEach(() => vi.resetAllMocks())
  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])(
    '%s の5MBちょうどを送れる',
    async (type) => {
      const uploaded = { key: 'temporary/a', url: 'https://s3.example/a' }
      vi.mocked(uploadImage).mockResolvedValue(uploaded)
      const slot = createImageSlot()
      const file = imageFile(type, 5 * 1024 * 1024)
      await fillImageSlot(slot, file)
      expect(uploadImage).toHaveBeenCalledExactlyOnceWith(file)
      expect(slot).toMatchObject({ image: uploaded, uploading: false, error: '' })
    },
  )
  it.each([
    ['video/mp4', 10, 'JPEG・PNG・WebP・GIF の画像を選んでください'],
    ['image/svg+xml', 10, 'JPEG・PNG・WebP・GIF の画像を選んでください'],
    ['image/png', 5 * 1024 * 1024 + 1, '画像は1枚5MBまでです'],
  ])('種類 %s・%i バイトは送る前に止める', async (type, size, message) => {
    const slot = createImageSlot()
    await expect(fillImageSlot(slot, imageFile(type, size))).resolves.toBeUndefined()
    expect(slot).toMatchObject({ image: null, uploading: false, error: message })
    expect(uploadImage).not.toHaveBeenCalled()
  })
  it.each([
    new ApiError(422, 'VALIDATION_ERROR', '誤り', { file: '画像を確認してください' }),
    new ApiError(500, 'INTERNAL_ERROR', '内部の文'),
    new ApiError(null, 'NETWORK_ERROR', '通信切れ'),
  ])('失敗を投げず、選び直す前の画像を残す（$status）', async (error) => {
    const before = { key: 'original', url: 'https://s3.example/original' }
    vi.mocked(uploadImage).mockRejectedValue(error)
    const slot = createImageSlot(before)
    await expect(fillImageSlot(slot, imageFile())).resolves.toBeUndefined()
    expect(slot.image).toEqual(before)
    expect(slot.uploading).toBe(false)
    expect(slot.error).toBe(
      error.status === 422 ? '画像を確認してください' : '画像の送信に失敗しました',
    )
  })
  it.each(['success', 'failure'])('送る途中で外すと、古い%s の返事を使わない', async (result) => {
    const pending = deferred<{ key: string; url: string }>()
    vi.mocked(uploadImage).mockReturnValue(pending.promise)
    const slot = createImageSlot()
    const done = fillImageSlot(slot, imageFile())
    expect(slot.uploading).toBe(true)
    clearImageSlot(slot)
    if (result === 'success') pending.resolve({ key: 'late', url: 'https://s3.example/late' })
    else pending.reject(new Error('古い失敗'))
    await done
    expect(slot).toMatchObject({ image: null, uploading: false, error: '' })
  })
})
