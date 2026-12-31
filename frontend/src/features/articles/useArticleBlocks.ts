import { computed, ref, shallowRef, type Ref } from 'vue'

import { BLOCK_MAX, IMAGE_MAX, type DraftBlock } from './articleForm'

// 書く画面のブロックの並びの操作。「元に戻す」は、次に足す・入れ替える・消すまで残る
export function useArticleBlocks(initial: DraftBlock[]) {
  const blocks: Ref<DraftBlock[]> = ref([...initial])
  const removed = shallowRef<{ block: DraftBlock; index: number } | null>(null)

  const full = computed(() => blocks.value.length >= BLOCK_MAX)
  const imagesFull = computed(
    () => blocks.value.filter((block) => block.type === 'image').length >= IMAGE_MAX,
  )
  const indexOf = (id: number) => blocks.value.findIndex((block) => block.id === id)

  function add(block: DraftBlock, index: number) {
    if (full.value || (block.type === 'image' && imagesFull.value)) return
    blocks.value.splice(index, 0, block)
    removed.value = null
  }

  function move(id: number, step: -1 | 1) {
    const from = indexOf(id)
    const to = from + step
    if (from < 0 || to < 0 || to >= blocks.value.length) return
    blocks.value.splice(to, 0, ...blocks.value.splice(from, 1))
    removed.value = null
  }

  // 画像の送信は止めない（「元に戻す」をしたら、返事がそのブロックに入っている）
  function remove(id: number) {
    const index = indexOf(id)
    if (index < 0) return
    const [block] = blocks.value.splice(index, 1)
    removed.value = { block: block!, index }
  }

  function restore() {
    if (!removed.value) return
    blocks.value.splice(removed.value.index, 0, removed.value.block)
    removed.value = null
  }

  return { blocks, removed, full, imagesFull, add, move, remove, restore }
}
