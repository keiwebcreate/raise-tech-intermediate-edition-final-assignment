import { hashtagNames } from '@/features/hashtags/hashtagText'
import { countCharacters, hasVisibleCharacter, trimContent } from '@/shared/text'
import type { SavedArticleDraft } from './articleDraftsApi'
import type { ArticleBlock, ArticleBlockInput, ArticleDetail } from './articlesApi'
import { createImageSlot, type ImageSlot } from './imageSlot'

// 書く画面の入力の、計算だけの関数。上限はサーバー（article_blocks.rb）と同じ
export const TITLE_MAX = 100
export const BODY_MAX = 10_000
export const BLOCK_MAX = 100
export const IMAGE_MAX = 10
export const ITEM_MAX = 30
export const HEADING_MAX = 100
export const CAPTION_MAX = 100
export const HASHTAG_MAX = 100

export type BlockType = ArticleBlock['type']
export const BLOCK_LABELS: Record<BlockType, string> = {
  heading: '見出し',
  paragraph: '段落',
  quote: '引用',
  list: '箇条書き',
  image: '画像',
}

// 画面の中のブロック。id は画面の中だけの番号（入れ替えても変わらない。サーバーに送らない）
export type DraftBlock =
  | { id: number; type: 'heading' | 'paragraph' | 'quote' | 'list'; text: string } // list は1行が1項目
  | { id: number; type: 'image'; slot: ImageSlot; caption: string }
export type ArticleDraft = { title: string; header: ImageSlot; blocks: DraftBlock[] }

let lastId = 0
const nextId = () => (lastId += 1)

export function newBlock(type: BlockType): DraftBlock {
  if (type === 'image') return { id: nextId(), type, slot: createImageSlot(), caption: '' }
  return { id: nextId(), type, text: '' }
}

export function emptyDraft(): ArticleDraft {
  return { title: '', header: createImageSlot(), blocks: [newBlock('paragraph')] }
}

// 知らない種類のブロックがあれば null。落として保存すると消えてしまうので、開かない
function fromBlock(block: ArticleBlock): DraftBlock | null {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'quote':
      return { id: nextId(), type: block.type, text: block.text }
    case 'list':
      return { id: nextId(), type: 'list', text: block.items.join('\n') }
    case 'image': {
      const slot = createImageSlot({ key: block.imageKey, url: block.imageUrl })
      return { id: nextId(), type: 'image', slot, caption: block.caption }
    }
    default:
      return null
  }
}

function fromBlocks(blocks: ArticleBlock[]): DraftBlock[] | null {
  const drafts: DraftBlock[] = []
  for (const block of blocks) {
    const draft = fromBlock(block)
    if (!draft) return null
    drafts.push(draft)
  }
  return drafts
}

// 編集で開くとき
export function fromArticle(article: ArticleDetail): ArticleDraft | null {
  const blocks = fromBlocks(article.blocks)
  if (!blocks) return null
  const key = article.headerImageKey
  const header = createImageSlot(key ? { key, url: article.headerImageUrl ?? '' } : null)
  return { title: article.title, header, blocks }
}

// 下書きの続きを書くとき。保存で空のブロックは除かれるので、0個なら空の段落を1つ入れる
export function fromSavedDraft(saved: SavedArticleDraft): ArticleDraft | null {
  const blocks = fromBlocks(saved.blocks)
  if (!blocks) return null
  return {
    title: saved.title,
    header: createImageSlot(saved.headerImage),
    blocks: blocks.length > 0 ? blocks : [newBlock('paragraph')],
  }
}

// 保存すると画像の置き場が変わるので、返事のキーと URL に入れ替える。
// 画像のブロックは上から順に対応させる。入れ物の image だけを替え、ほかは変えない
export function applySavedImages(draft: ArticleDraft, saved: SavedArticleDraft): void {
  if (draft.header.image && saved.headerImage) draft.header.image = { ...saved.headerImage }

  const slots = draft.blocks.flatMap((block) => (block.type === 'image' ? [block.slot] : []))
  const images = saved.blocks.flatMap((block) =>
    block.type === 'image' ? [{ key: block.imageKey, url: block.imageUrl }] : [],
  )
  if (slots.length !== images.length) return
  slots.forEach((slot, index) => {
    slot.image = images[index]!
  })
}

export function listItems(text: string): string[] {
  return text
    .split('\n')
    .map(trimContent)
    .filter((item) => item !== '')
}

function toBlockInput(block: DraftBlock): ArticleBlockInput {
  if (block.type === 'image') {
    return { type: 'image', imageKey: block.slot.image?.key ?? null, caption: block.caption }
  }
  if (block.type === 'list') return { type: 'list', items: listItems(block.text) }
  return { type: block.type, text: block.text }
}

// 並びも数も変えない（サーバーの誤りの blocks.{番号} が、送った並びの番号になる）
export function toBlockInputs(blocks: DraftBlock[]): ArticleBlockInput[] {
  return blocks.map(toBlockInput)
}

// ブロックの中の、数える文字列（前後の空白を取ったもの）
function blockTexts(block: DraftBlock): string[] {
  if (block.type === 'list') return listItems(block.text)
  return [trimContent(block.type === 'image' ? block.caption : block.text)]
}

export function countBody(blocks: DraftBlock[]): number {
  return blocks.flatMap(blockTexts).reduce((total, text) => total + countCharacters(text), 0)
}

function articleHashtagText(blocks: DraftBlock[]): string {
  return blocks
    .filter((block) => block.type !== 'heading' && block.type !== 'image')
    .flatMap(blockTexts)
    .join('\n')
}

function blockError(block: DraftBlock): string | null {
  if (block.type === 'heading') {
    return countCharacters(trimContent(block.text)) > HEADING_MAX
      ? '見出しは100文字以内で入力してください'
      : null
  }
  if (block.type === 'list') {
    return listItems(block.text).length > ITEM_MAX ? '箇条書きの項目は30個までです' : null
  }
  if (block.type !== 'image') return null
  if (countCharacters(trimContent(block.caption)) > CAPTION_MAX) {
    return '画像の説明は100文字以内で入力してください'
  }
  // 画像がないのは送れなかったブロック。黙って除かずに止める
  if (block.slot.image) return null
  return block.slot.error || '画像・動画が見つかりません。選び直してください'
}

// キーと順はサーバーと同じ（title → blocks → blocks.{番号}）。文言は article.md 5章。
// draft は下書きの保存。題名と本文は空でもよいが、上限と画像のないブロックは同じように止める
export function validateArticle(
  title: string,
  blocks: DraftBlock[],
  options?: { draft?: boolean },
): Record<string, string> {
  const errors: Record<string, string> = {}

  if (!options?.draft && !hasVisibleCharacter(title)) errors.title = '題名を入力してください'
  else if (countCharacters(trimContent(title)) > TITLE_MAX) {
    errors.title = '題名は100文字以内で入力してください'
  }

  const images = blocks.filter((block) => block.type === 'image').length
  if (blocks.length > BLOCK_MAX) errors.blocks = 'ブロックは100個までです'
  else if (images > IMAGE_MAX) errors.blocks = '記事の中の画像は10枚までです'
  else if (countBody(blocks) > BODY_MAX) errors.blocks = '本文は10,000文字以内で入力してください'

  blocks.forEach((block, index) => {
    const message = blockError(block)
    if (message) errors[`blocks.${index}`] = message
  })

  const blocksFailed = Object.keys(errors).some((key) => key.startsWith('blocks'))
  if (!options?.draft && !blocksFailed) {
    if (countBody(blocks) === 0) errors.blocks = '本文を入力してください'
    else if (hashtagNames(articleHashtagText(blocks)).length > HASHTAG_MAX) {
      errors.blocks = `ハッシュタグは1つの記事に${HASHTAG_MAX}個までです`
    }
  }
  return errors
}

// 空のブロック（article.md 4.2。サーバーが取り除くもの）
function isEmptyBlock(block: DraftBlock): boolean {
  if (block.type === 'image' && block.slot.image) return false
  return blockTexts(block).every((text) => text === '')
}

// 前後の空白を取り、空のブロックを除く
function tidyBlocks(blocks: DraftBlock[]): DraftBlock[] {
  return blocks
    .filter((block) => !isEmptyBlock(block))
    .map((block) =>
      block.type === 'image'
        ? { ...block, caption: trimContent(block.caption) }
        : { ...block, text: trimContent(block.text) },
    )
}

// 変えたかを比べる。画面用の番号と、期限で変わる画像の URL は入れない
export function snapshot(draft: ArticleDraft, bookId: number | null): string {
  return JSON.stringify([
    trimContent(draft.title),
    draft.header.image?.key ?? null,
    toBlockInputs(tidyBlocks(draft.blocks)),
    bookId,
  ])
}

// プレビューに出す形。画像がないブロックは出せないので除く。excerpt と readingMinutes は使わない仮の値
export function toPreview(draft: ArticleDraft): ArticleDetail {
  const blocks = tidyBlocks(draft.blocks).flatMap<ArticleBlock>((block) => {
    if (block.type === 'list') return [{ type: 'list', items: listItems(block.text) }]
    if (block.type !== 'image') return [{ type: block.type, text: block.text }]
    const image = block.slot.image
    if (!image) return []
    return [{ type: 'image', imageKey: image.key, imageUrl: image.url, caption: block.caption }]
  })
  return {
    title: hasVisibleCharacter(draft.title) ? trimContent(draft.title) : '（題名なし）',
    headerImageKey: draft.header.image?.key ?? null,
    headerImageUrl: draft.header.image?.url ?? null,
    excerpt: '',
    readingMinutes: 1,
    blocks,
  }
}
