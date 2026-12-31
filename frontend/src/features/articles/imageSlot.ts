import { reactive, toRaw } from 'vue'

import { invalidImageReason, uploadFailureMessage } from '@/features/posts/imageFile'
import { uploadImage } from '@/features/posts/postsApi'
import type { AttachedImage } from '@/features/posts/useImageAttachments'

// 記事の画像1枚の入れ物（見出し画像と、画像のブロック）。送った返事は、番号ではなく入れ物に入れる。
// 送っている間にブロックを動かしても、消して「元に戻す」をしても、正しい所に入る
export type ImageSlot = { image: AttachedImage | null; uploading: boolean; error: string }

// 入れ物ごとの、何回目の送信か。外したあとに届いた返事を使わないために覚える
const turns = new WeakMap<ImageSlot, number>()

function nextTurn(slot: ImageSlot): number {
  const turn = (turns.get(toRaw(slot)) ?? 0) + 1
  turns.set(toRaw(slot), turn)
  return turn
}

export function createImageSlot(image: AttachedImage | null = null): ImageSlot {
  return reactive({ image, uploading: false, error: '' })
}

// 確かめて送る。失敗しても投げずに入れ物に文を入れ、前の画像は残す
export async function fillImageSlot(slot: ImageSlot, file: File): Promise<void> {
  slot.error = ''
  const invalid = invalidImageReason(file)
  if (invalid) {
    slot.error = invalid
    return
  }

  const turn = nextTurn(slot)
  const outdated = () => turns.get(toRaw(slot)) !== turn
  slot.uploading = true
  try {
    const uploaded = await uploadImage(file)
    if (outdated()) return
    slot.image = uploaded
  } catch (failure) {
    if (outdated()) return
    slot.error = uploadFailureMessage(failure)
  }
  slot.uploading = false
}

export function clearImageSlot(slot: ImageSlot): void {
  nextTurn(slot)
  slot.image = null
  slot.uploading = false
  slot.error = ''
}
