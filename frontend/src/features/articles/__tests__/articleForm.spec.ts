import { describe, expect, it } from 'vitest'
import type { ArticleBlock, ArticleBlockInput } from '../articlesApi'
import {
  TITLE_MAX,
  BODY_MAX,
  BLOCK_MAX,
  IMAGE_MAX,
  ITEM_MAX,
  HEADING_MAX,
  CAPTION_MAX,
  BLOCK_LABELS,
  newBlock,
  emptyDraft,
  fromArticle,
  listItems,
  toBlockInputs,
  countBody,
  validateArticle,
  snapshot,
  toPreview,
  fromSavedDraft,
  applySavedImages,
  type ArticleDraft,
  type DraftBlock,
} from '../articleForm'
import type { SavedArticleDraft } from '../articleDraftsApi'
import { articleDetail, draftBlocks, savedDraft } from './fixtures'

const paragraph = (text: string, id = 1): DraftBlock => ({ id, type: 'paragraph', text })
const image = (caption = '', id = 2): DraftBlock => ({
  id,
  type: 'image',
  caption,
  slot: {
    image: { key: `temporary/${id}.webp`, url: `https://s3.example/${id}` },
    uploading: false,
    error: '',
  },
})

describe('記事の入力を計算する', () => {
  it('上限と5種類の名前を設計どおり公開する', () => {
    expect([TITLE_MAX, BODY_MAX, BLOCK_MAX, IMAGE_MAX, ITEM_MAX, HEADING_MAX, CAPTION_MAX]).toEqual(
      [100, 10_000, 100, 10, 30, 100, 100],
    )
    expect(BLOCK_LABELS).toEqual({
      heading: '見出し',
      paragraph: '段落',
      quote: '引用',
      list: '箇条書き',
      image: '画像',
    })
  })
  it('初期値は空の段落1つ。新しいブロックの ID は重ならない', () => {
    const draft = emptyDraft()
    expect(draft.title).toBe('')
    expect(draft.header).toMatchObject({ image: null, uploading: false, error: '' })
    expect(draft.blocks).toEqual([{ id: expect.any(Number), type: 'paragraph', text: '' }])
    const blocks = [...draft.blocks, ...draftBlocks().map((b) => newBlock(b.type))]
    expect(new Set(blocks.map((b) => b.id)).size).toBe(blocks.length)
  })
  it('送るキーを全体で比較し、URL・id・slot を送らず空の番号も残す', () => {
    const blocks = draftBlocks()
    blocks.splice(1, 0, paragraph(''))
    const inputs = toBlockInputs(blocks)
    expect(inputs).toEqual([
      { type: 'heading', text: '見出し' },
      { type: 'paragraph', text: '' },
      { type: 'paragraph', text: '段落' },
      { type: 'quote', text: '引用' },
      { type: 'list', items: ['一つ目', '二つ目'] },
      { type: 'image', imageKey: 'temporary/a.webp', caption: '説明' },
    ])
    expect(inputs.map((b: ArticleBlockInput) => Object.keys(b).sort())).toEqual([
      ['text', 'type'],
      ['text', 'type'],
      ['text', 'type'],
      ['text', 'type'],
      ['items', 'type'],
      ['caption', 'imageKey', 'type'],
    ])
  })
  it('箇条書きは空行を除き全角・半角の前後空白を取り除く', () => {
    expect(listItems('　 一つ目　\n\n \r\n　二つ目 \n')).toEqual(['一つ目', '二つ目'])
  })
  it('絵文字・𠮷を1文字として本文だけ数え、項目・説明もそれぞれ trim する', () => {
    expect(
      countBody([
        paragraph('  😀𠮷  '),
        { id: 3, type: 'heading', text: '　見　' },
        { id: 4, type: 'quote', text: ' 引用 ' },
        { id: 5, type: 'list', text: ' 一 \n 二 \n ' },
        image(' 説明 '),
      ]),
    ).toBe(9)
    const draft = {
      ...emptyDraft(),
      title: '題名は含まない'.repeat(50),
      blocks: [paragraph('本文')],
    }
    expect(countBody(draft.blocks)).toBe(2)
  })
  const limits = [
    {
      name: '題名',
      max: 100,
      key: 'title',
      message: '題名は100文字以内で入力してください',
      make: (n: number) => ({ title: '😀'.repeat(n), blocks: [paragraph('本文')] }),
    },
    {
      name: '見出し',
      max: 100,
      key: 'blocks.0',
      message: '見出しは100文字以内で入力してください',
      make: (n: number) => ({
        title: '題',
        blocks: [{ id: 1, type: 'heading' as const, text: '𠮷'.repeat(n) }],
      }),
    },
    {
      name: '説明',
      max: 100,
      key: 'blocks.0',
      message: '画像の説明は100文字以内で入力してください',
      make: (n: number) => ({ title: '題', blocks: [image('😀'.repeat(n))] }),
    },
    {
      name: '項目',
      max: 30,
      key: 'blocks.0',
      message: '箇条書きの項目は30個までです',
      make: (n: number) => ({
        title: '題',
        blocks: [
          { id: 1, type: 'list' as const, text: Array.from({ length: n }, () => '一').join('\n') },
        ],
      }),
    },
    {
      name: 'ブロック',
      max: 100,
      key: 'blocks',
      message: 'ブロックは100個までです',
      make: (n: number) => ({
        title: '題',
        blocks: Array.from({ length: n }, (_, i) => paragraph(i === 0 ? '本文' : '', i)),
      }),
    },
    {
      name: '画像',
      max: 10,
      key: 'blocks',
      message: '記事の中の画像は10枚までです',
      make: (n: number) => ({
        title: '題',
        blocks: Array.from({ length: n }, (_, i) => image('文', i)),
      }),
    },
    {
      name: '本文',
      max: 10_000,
      key: 'blocks',
      message: '本文は10,000文字以内で入力してください',
      make: (n: number) => ({ title: '題', blocks: [paragraph('😀'.repeat(n))] }),
    },
  ]
  it.each(limits)(
    '$name の上限ちょうどは通り、1つ超えると指定欄だけが誤り',
    ({ max, key, message, make }) => {
      const exact = make(max)
      expect(validateArticle(exact.title, exact.blocks)).toEqual({})
      const over = make(max + 1)
      expect(validateArticle(over.title, over.blocks)).toEqual({ [key]: message })
    },
  )
  it.each(['', ' \n　', '\u200b\u200d\ufeff'])('題名 %j は見えないので必須の誤り', (title) => {
    expect(validateArticle(title, [paragraph('文')])).toEqual({ title: '題名を入力してください' })
  })
  it('説明のない画像だけなら本文必須。画像自体は壊れていない', () => {
    expect(validateArticle('題', [image()])).toEqual({ blocks: '本文を入力してください' })
  })
  it('送信失敗の画像は黙って除かず、その場所の誤りにする', () => {
    const broken = image()
    if (broken.type !== 'image') throw new Error('画像の見本')
    broken.slot.image = null
    broken.slot.error = '画像の送信に失敗しました'
    expect(validateArticle('題', [broken])).toEqual({ 'blocks.0': '画像の送信に失敗しました' })
    broken.slot.error = ''
    expect(validateArticle('題', [broken])).toEqual({
      'blocks.0': '画像・動画が見つかりません。選び直してください',
    })
    expect(toBlockInputs([broken])).toEqual([{ type: 'image', imageKey: null, caption: '' }])
  })
  it('誤りは title → blocks → blocks.番号。総数の誤りは100個を最優先', () => {
    const blocks = [
      { id: 1, type: 'heading' as const, text: 'あ'.repeat(101) },
      image('あ'.repeat(101)),
      ...Array.from({ length: 11 }, (_, i) => image('', i + 3)),
      paragraph('あ'.repeat(10_001)),
      ...Array.from({ length: 87 }, (_, i) => paragraph('', i + 20)),
    ]
    expect(Object.entries(validateArticle('', blocks))).toEqual([
      ['title', '題名を入力してください'],
      ['blocks', 'ブロックは100個までです'],
      ['blocks.0', '見出しは100文字以内で入力してください'],
      ['blocks.1', '画像の説明は100文字以内で入力してください'],
    ])
    expect(validateArticle('題', blocks.slice(0, 14)).blocks).toBe('記事の中の画像は10枚までです')
  })
  describe('B-06：公開時のハッシュタグ数', () => {
    const tags = Array.from({ length: 101 }, (_, index) => `#tag${index + 1}`)
    const mixed = (count: number): DraftBlock[] => [
      paragraph(tags.slice(0, 40).join(' ')),
      { id: 2, type: 'quote', text: tags.slice(40, 80).join(' ') },
      { id: 3, type: 'list', text: tags.slice(80, count).join('\n') },
    ]

    it('段落・引用・箇条書きにまたがって異なるタグが100個なら通る', () => {
      expect(validateArticle('題', mixed(100))).toEqual({})
    })

    it('段落・引用・箇条書きを合計して異なるタグが101個なら止める', () => {
      expect(validateArticle('題', mixed(101))).toEqual({
        blocks: 'ハッシュタグは1つの記事に100個までです',
      })
    })

    it('大文字・全角・同一名は同じタグとして1個に数える', () => {
      expect(validateArticle('題', [...mixed(100), paragraph('#Tag1 #ｔａｇ１ #tag1', 4)])).toEqual(
        {},
      )
    })

    it.each([
      { id: 4, type: 'heading', text: '#見出しだけ' } satisfies DraftBlock,
      image('#画像の説明だけ', 4),
      paragraph('#123', 4),
    ])('$type に数えないタグを足しても100個のまま通る', (block) => {
      expect(validateArticle('題', [...mixed(100), block])).toEqual({})
    })

    it('下書きでは異なるタグが101個でも通る', () => {
      expect(validateArticle('題', mixed(101), { draft: true })).toEqual({})
    })

    it('本文全体の上限エラーがあるときはタグ数のエラーを重ねない', () => {
      expect(validateArticle('題', [...mixed(101), paragraph('あ'.repeat(10_001), 4)])).toEqual({
        blocks: '本文は10,000文字以内で入力してください',
      })
    })

    it('個別ブロックのエラーがあるときもタグ数のエラーを重ねない', () => {
      expect(
        validateArticle('題', [...mixed(101), { id: 4, type: 'heading', text: 'あ'.repeat(101) }]),
      ).toEqual({ 'blocks.3': '見出しは100文字以内で入力してください' })
    })
  })

  it('全文を編集用に直して送ると、5種類とも元のキーと並びに戻る', () => {
    const article = articleDetail()
    const draft = fromArticle(article)
    expect(draft).not.toBeNull()
    expect(draft!.header.image).toEqual({
      key: article.headerImageKey,
      url: article.headerImageUrl,
    })
    expect(toBlockInputs(draft!.blocks)).toEqual(
      article.blocks.map((block) => {
        if (block.type !== 'image') return block
        return { type: block.type, imageKey: block.imageKey, caption: block.caption }
      }),
    )
    expect(draft!.blocks.find((b: DraftBlock) => b.type === 'list')).toMatchObject({
      text: '歩くこと #散歩\n話すこと #会話',
    })
  })
  it('知らない種類を落として保存しないよう、null を返す', () => {
    const unknown = { type: 'future', text: '残すべき本文' } as unknown as ArticleBlock
    expect(fromArticle(articleDetail({ blocks: [unknown] }))).toBeNull()
  })
  it('snapshot は前後空白と空の段落を無視し、並び・本の変更は区別する', () => {
    const draft = { ...emptyDraft(), title: '題', blocks: [paragraph('文'), paragraph('次', 2)] }
    expect(
      snapshot(
        {
          ...draft,
          title: ' 題 ',
          blocks: [paragraph(' 文 '), paragraph('次', 2), paragraph(' ', 3)],
        },
        null,
      ),
    ).toBe(snapshot(draft, null))
    expect(snapshot({ ...draft, blocks: [...draft.blocks].reverse() }, null)).not.toBe(
      snapshot(draft, null),
    )
    expect(snapshot(draft, 7)).not.toBe(snapshot(draft, null))
  })
  it('プレビューは空を除き、題名なしと前後空白を整える', () => {
    const preview = toPreview({ ...emptyDraft(), blocks: [paragraph(' '), paragraph(' 本文 ')] })
    expect(preview.title).toBe('（題名なし）')
    expect(preview.blocks).toEqual([{ type: 'paragraph', text: '本文' }])
  })

  describe('下書き', () => {
    it('詳細の5種類・見出し画像を、書く画面の形にする', () => {
      const saved = savedDraft()
      const draft = fromSavedDraft(saved)
      expect(draft).not.toBeNull()
      expect(draft!.title).toBe(saved.title)
      expect(draft!.header).toMatchObject({ image: saved.headerImage, uploading: false, error: '' })
      expect(toBlockInputs(draft!.blocks)).toEqual([
        { type: 'heading', text: '下書きの見出し' },
        { type: 'paragraph', text: '下書きの段落' },
        { type: 'quote', text: '下書きの引用' },
        { type: 'list', items: ['一つ目', '二つ目'] },
        { type: 'image', imageKey: 'drafts/1/a.webp', caption: '下書きの画像' },
      ])
      expect(new Set(draft!.blocks.map((block: DraftBlock) => block.id)).size).toBe(5)
    })
    it('見出し画像がなければ、空の入れ物', () => {
      expect(fromSavedDraft(savedDraft({ headerImage: null }))!.header.image).toBeNull()
    })
    it('ブロックが0個なら、空の段落を1つ入れる', () => {
      expect(fromSavedDraft(savedDraft({ title: '', blocks: [] }))!.blocks).toEqual([
        { id: expect.any(Number), type: 'paragraph', text: '' },
      ])
    })
    it('知らない種類があれば、落とさず null', () => {
      const unknown = { type: 'future', text: '残すべき本文' } as unknown as ArticleBlock
      expect(fromSavedDraft(savedDraft({ blocks: [unknown] }))).toBeNull()
    })

    it.each(['', ' \n　'])('下書きの確かめは、題名と本文が %j でもよい', (text) => {
      expect(validateArticle(text, [paragraph(text)], { draft: true })).toEqual({})
    })
    it('下書きの確かめは、ブロックが0個でもよい', () => {
      expect(validateArticle('', [], { draft: true })).toEqual({})
    })
    it.each(limits)('下書きでも $name の上限は守る', ({ max, key, message, make }) => {
      const exact = make(max)
      expect(validateArticle(exact.title, exact.blocks, { draft: true })).toEqual({})
      const over = make(max + 1)
      expect(validateArticle(over.title, over.blocks, { draft: true })).toEqual({ [key]: message })
    })
    it('下書きでも、画像のないブロックは止める', () => {
      const broken = image()
      if (broken.type !== 'image') throw new Error('画像の見本')
      broken.slot.image = null
      expect(validateArticle('', [broken], { draft: true })).toEqual({
        'blocks.0': '画像・動画が見つかりません。選び直してください',
      })
    })
    it.each([undefined, {}, { draft: false }])(
      '指定が %j なら、今までどおり題名と本文が必須',
      (options) => {
        expect(validateArticle('', [paragraph('')], options)).toEqual({
          title: '題名を入力してください',
          blocks: '本文を入力してください',
        })
      },
    )

    // 画面の下書き：画像の間と前に、空のブロックがある
    const screenDraft = (): ArticleDraft => {
      const draft = emptyDraft()
      draft.title = '題'
      draft.header.image = { key: 'temporary/header.webp', url: 'https://s3.example/tmp-header' }
      draft.blocks = [paragraph('', 31), image(' 一枚目 ', 32), paragraph(' ', 33), image('', 34)]
      return draft
    }
    const movedImage = (name: string, caption: string): ArticleBlock => ({
      type: 'image',
      imageKey: `drafts/1/${name}.webp`,
      imageUrl: `https://s3.example/drafts/${name}`,
      caption,
    })
    const response = (values: Partial<SavedArticleDraft> = {}) =>
      savedDraft({
        headerImage: { key: 'drafts/1/header.webp', url: 'https://s3.example/drafts/header' },
        blocks: [movedImage('32', '一枚目'), movedImage('34', '')],
        ...values,
      })
    const texts = (draft: ArticleDraft) =>
      draft.blocks.map((block: DraftBlock) => [
        block.id,
        block.type,
        block.type === 'image' ? block.caption : block.text,
      ])

    it('保存の返事のキーと URL を、画像のブロックへ上から順に入れる。ほかは変えない', () => {
      const draft = screenDraft()
      const before = texts(draft)
      const slots = draft.blocks.map((block) => (block.type === 'image' ? block.slot : null))
      const header = draft.header
      applySavedImages(draft, response())
      expect(
        draft.blocks.map((block) => (block.type === 'image' ? block.slot.image : null)),
      ).toEqual([
        null,
        { key: 'drafts/1/32.webp', url: 'https://s3.example/drafts/32' },
        null,
        { key: 'drafts/1/34.webp', url: 'https://s3.example/drafts/34' },
      ])
      expect(draft.header.image).toEqual({
        key: 'drafts/1/header.webp',
        url: 'https://s3.example/drafts/header',
      })
      expect(texts(draft)).toEqual(before)
      // 入れ物は同じものを持ち続ける（中の image だけを替える）
      expect(draft.header).toBe(header)
      draft.blocks.forEach((block, index) =>
        expect(block.type === 'image' ? block.slot : null).toBe(slots[index]),
      )
    })
    it('見出し画像を付けていなければ、見出し画像には何もしない', () => {
      const draft = screenDraft()
      draft.header.image = null
      applySavedImages(draft, response())
      expect(draft.header.image).toBeNull()
    })
    it('画像の数が違えば、ブロックには何もしない', () => {
      const draft = screenDraft()
      applySavedImages(draft, response({ blocks: [movedImage('32', '一枚目')] }))
      expect(
        draft.blocks.flatMap((block) => (block.type === 'image' ? [block.slot.image?.key] : [])),
      ).toEqual(['temporary/32.webp', 'temporary/34.webp'])
    })
  })
})
