import type { Media } from '@/features/posts/postsApi'
import type { ArticleDetail } from './articlesApi'

// 記事の中の画像の並び（大きな表示で左右の矢印で移る順）

function headerImages({ headerImageKey, headerImageUrl }: ArticleDetail): Media[] {
  if (headerImageUrl === null) return []
  return [{ type: 'image', key: headerImageKey ?? headerImageUrl, url: headerImageUrl }]
}

// 大きな表示に渡す並び。見出し画像（あれば）→ 本文の画像の順
export function articleImages(article: ArticleDetail): Media[] {
  const inBody = article.blocks.flatMap((block): Media[] =>
    block.type === 'image' ? [{ type: 'image', key: block.imageKey, url: block.imageUrl }] : [],
  )
  return [...headerImages(article), ...inBody]
}

// 本文の blocks[blockIndex] が、その並びの何番目か（0 から）
export function imageIndexOf(article: ArticleDetail, blockIndex: number): number {
  const before = article.blocks.slice(0, blockIndex).filter((block) => block.type === 'image')
  return headerImages(article).length + before.length
}
