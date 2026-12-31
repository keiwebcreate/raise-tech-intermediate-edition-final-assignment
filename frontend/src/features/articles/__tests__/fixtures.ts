import type { ArticleCard, ArticleDetail } from '../articlesApi'
import type { Post, PostDetail } from '@/features/posts/postsApi'
import { post, postDetail } from '../../posts/__tests__/fixtures'

export function articleCard(values: Partial<ArticleCard> = {}): ArticleCard {
  return {
    title: '夜のピクニックを読んで考えたこと',
    headerImageUrl: 'https://s3.example/articles/header.webp?signature=header',
    excerpt: '歩くことと話すこと。#読書会 で考えた…',
    readingMinutes: 5,
    ...values,
  }
}

export function articleDetail(values: Partial<ArticleDetail> = {}): ArticleDetail {
  return {
    ...articleCard(),
    headerImageKey: 'articles/2026/12/header.webp',
    blocks: [
      { type: 'heading', text: '読んだきっかけ #見出し' },
      { type: 'paragraph', text: '  高校生のときに読んだ本。\n#読書会 で話した。 ' },
      { type: 'quote', text: 'みんなで夜を歩く。\n#引用' },
      { type: 'list', items: ['歩くこと #散歩', '話すこと #会話'] },
      {
        type: 'image',
        imageKey: 'articles/2026/12/a.webp',
        imageUrl: 'https://s3.example/articles/a.webp?signature=a',
        caption: '読書会のメモ #説明',
      },
      {
        type: 'image',
        imageKey: 'articles/2026/12/b.webp',
        imageUrl: 'https://s3.example/articles/b.webp?signature=b',
        caption: '',
      },
    ],
    ...values,
  }
}

export function articlePost(values: Partial<Post> = {}): Post {
  return { ...post(), type: 'article', content: null, media: [], article: articleCard(), ...values }
}

export function articlePostDetail(values: Partial<PostDetail> = {}): PostDetail {
  return {
    ...postDetail(),
    type: 'article',
    content: null,
    media: [],
    article: articleDetail(),
    ...values,
  }
}
