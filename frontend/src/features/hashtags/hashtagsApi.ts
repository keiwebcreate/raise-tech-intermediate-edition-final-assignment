import { api } from '@/shared/api/client'

export type Hashtag = { name: string } // そろえた形。# は付かない

// ハッシュタグの名前の一部で探す（hashtag.md 7章）。20件までで、続きはない
export async function searchHashtags(q: string): Promise<{ items: Hashtag[] }> {
  const { data } = await api.get<{ items: Hashtag[] }>('/hashtags', { params: { q } })
  return data
}
