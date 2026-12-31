import type { ArticleCard, ArticleDetail } from '../articlesApi'
import type { Post, PostDetail } from '@/features/posts/postsApi'
import { post, postDetail } from '../../posts/__tests__/fixtures'
import type { DraftBlock } from '../articleForm'
import type { ArticleDraftSummary, SavedArticleDraft } from '../articleDraftsApi'
import { book } from '../../books/__tests__/fixtures'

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

// 下書きの詳細。updatedAt は去年なので、いつ流しても「2025年12月28日 21:05 に保存」
export function savedDraft(overrides: Partial<SavedArticleDraft> = {}): SavedArticleDraft {
  return {
    id: 9,
    title: '書きかけの題名',
    headerImage: {
      key: 'drafts/1/header.webp',
      url: 'https://s3.example/drafts/header.webp?signature=header',
    },
    blocks: [
      { type: 'heading', text: '下書きの見出し' },
      { type: 'paragraph', text: '下書きの段落' },
      { type: 'quote', text: '下書きの引用' },
      { type: 'list', items: ['一つ目', '二つ目'] },
      {
        type: 'image',
        imageKey: 'drafts/1/a.webp',
        imageUrl: 'https://s3.example/drafts/a.webp?signature=a',
        caption: '下書きの画像',
      },
    ],
    group: { id: 5, name: 'SF 読書会', joinPolicy: 'open' },
    book: { id: book.id, title: book.title, authors: book.authors },
    createdAt: '2025-12-27T00:00:00.000Z',
    updatedAt: '2025-12-28T12:05:00.000Z',
    ...overrides,
  }
}

export function draftSummary(overrides: Partial<ArticleDraftSummary> = {}): ArticleDraftSummary {
  return {
    id: 9,
    title: '書きかけの題名',
    excerpt: '友だちに勧められて読んだ…',
    updatedAt: '2025-12-28T12:05:00.000Z',
    ...overrides,
  }
}

// API の見本とは分ける。slot は描画とアップロードで同じ入れ物を持ち続ける。
export function draftBlocks(): DraftBlock[] {
  return [
    { id: 11, type: 'heading', text: '見出し' },
    { id: 12, type: 'paragraph', text: '段落' },
    { id: 13, type: 'quote', text: '引用' },
    { id: 14, type: 'list', text: ' 一つ目 \n\n 二つ目 ' },
    {
      id: 15,
      type: 'image',
      slot: {
        image: { key: 'temporary/a.webp', url: 'https://s3.example/a.webp' },
        uploading: false,
        error: '',
      },
      caption: '説明',
    },
  ]
}

export function imageFile(type = 'image/png', size = 10): File {
  return new File([new Uint8Array(size)], 'article.png', { type })
}
