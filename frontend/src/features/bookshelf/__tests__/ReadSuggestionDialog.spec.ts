import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/features/auth/authStore'
import ReadSuggestionDialog from '@/features/bookshelf/ReadSuggestionDialog.vue'
import { useReadSuggestionStore } from '@/features/bookshelf/readSuggestionStore'
import { useComposerStore } from '@/features/posts/composerStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { book, entry } from '../../books/__tests__/fixtures'
import { mountPart } from '../../posts/__tests__/mountPosts'

const QUESTION = '読み終えた感想を投稿しますか？'
const NOTICE = '投稿はほかの人にも見えます'
const attached = { id: book.id, title: book.title, authors: book.authors }

describe('読了のときの投稿のおすすめ（BK-05）', () => {
  beforeEach(() => {
    stubBrowserForVuetify()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function setup(values: Parameters<typeof entry>[0] = {}) {
    const { pinia } = await mountPart(ReadSuggestionDialog)
    const suggestion = useReadSuggestionStore(pinia)
    const composer = useComposerStore(pinia)
    suggestion.suggest(entry({ status: 'read', ...values }))
    await flushPromises()
    return { pinia, suggestion, composer }
  }

  it('おすすめがなければ何も出さない', async () => {
    await mountPart(ReadSuggestionDialog)

    expect(body().text()).not.toContain(QUESTION)
  })

  it('「投稿する」と「あとで」を出す。「あとで」は何もしない', async () => {
    const { suggestion, composer } = await setup({ review: 'よかった' })
    expect(body().text()).toContain(QUESTION)
    expect(body().get('[data-test="confirm"]').text()).toBe('投稿する')
    expect(body().get('[data-test="cancel"]').text()).toBe('あとで')

    await click('[data-test="cancel"]')

    expect(suggestion.entry).toBeNull()
    expect(composer.target).toBeNull()
  })

  it.each([
    ['公開で280文字以内なら、本文に入れる', 'あ'.repeat(280), 'あ'.repeat(280)],
    ['前後の改行は数えない', `${'あ'.repeat(280)}\n`, `${'あ'.repeat(280)}\n`],
    ['絵文字は1文字と数える', '📚'.repeat(280), '📚'.repeat(280)],
    ['公開でも281文字以上なら、空にする', 'あ'.repeat(281), undefined],
    ['感想がなければ、空のまま', null, undefined],
  ])('%s', async (_name, review, content) => {
    const { suggestion, composer } = await setup({ review })

    await click('[data-test="confirm"]')

    expect(composer.target).toEqual({ mode: 'create', book: attached, content })
    expect(suggestion.entry).toBeNull()
  })

  it('「自分だけ」の感想は本文に入れず、「投稿はほかの人にも見えます」を出す', async () => {
    const { composer } = await setup({ review: '自分だけの感想', isPublic: false })

    await click('[data-test="confirm"]')

    expect(composer.target).toEqual({ mode: 'create', book: attached, notice: NOTICE })
    expect(JSON.stringify(composer.target)).not.toContain('自分だけの感想')
  })

  it('別の人に変わったら、前の人のおすすめは消す', async () => {
    const { pinia, suggestion } = await setup({ review: 'よかった' })

    useAuthStore(pinia).user = null

    expect(suggestion.entry).toBeNull()
  })
})
