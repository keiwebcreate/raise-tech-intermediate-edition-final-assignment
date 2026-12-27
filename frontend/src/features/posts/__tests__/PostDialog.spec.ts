import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import BookPickerDialog from '@/features/books/BookPickerDialog.vue'
import { useComposerStore } from '@/features/posts/composerStore'
import PostDialog from '@/features/posts/PostDialog.vue'
import * as postsApi from '@/features/posts/postsApi'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { book } from '../../books/__tests__/fixtures'
import { post } from './fixtures'
import { mountPart } from './mountPosts'

vi.mock('@/features/posts/postsApi')

const DISCARD = '編集内容を破棄しますか？'

describe('PostDialog（M-01）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function setup() {
    const { wrapper, pinia } = await mountPart(PostDialog)
    const composer = useComposerStore(pinia)
    const type = async (text: string) => {
      await body().get('textarea[name="content"]').setValue(text)
      await flushPromises()
    }
    const open = async (start: () => void) => {
      start()
      await flushPromises()
    }
    const textareaValue = () =>
      (body().get('textarea[name="content"]').element as HTMLTextAreaElement).value
    return { wrapper, composer, type, open, textareaValue }
  }

  it('何も書いていなければ、確かめずに閉じる', async () => {
    const { composer, open } = await setup()
    await open(() => composer.openNew())

    await click('[data-test="close"]')

    expect(composer.target).toBeNull()
    expect(body().text()).not.toContain(DISCARD)
  })

  it('書きかけで閉じると確かめる。キャンセルは残し、破棄すると閉じて次は空', async () => {
    const { composer, type, open, textareaValue } = await setup()
    await open(() => composer.openNew())
    await type('書きかけ')

    await click('[data-test="close"]')
    expect(body().text()).toContain(DISCARD)
    expect(composer.target).not.toBeNull()
    await click('[data-test="cancel"]')
    expect(textareaValue()).toBe('書きかけ')

    await click('[data-test="close"]')
    await click('[data-test="confirm"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openNew())
    expect(textareaValue()).toBe('')
  })

  it('編集は、直していなければ確かめずに閉じ、直していたら確かめる', async () => {
    const { composer, type, open } = await setup()
    await open(() => composer.openEdit(post({ content: 'もとの本文' })))
    await click('[data-test="close"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openEdit(post({ content: 'もとの本文' })))
    await type('直した本文')
    await click('[data-test="close"]')
    expect(body().text()).toContain(DISCARD)
  })

  it('本を付けただけ・外しただけでも、閉じるときに確かめる', async () => {
    const { wrapper, composer, open } = await setup()
    await open(() => composer.openNew())
    wrapper.findComponent(BookPickerDialog).vm.$emit('pick', book)
    await flushPromises()

    await click('[data-test="close"]')
    expect(body().text()).toContain(DISCARD)
    await click('[data-test="confirm"]')

    await open(() => composer.openEdit(post({ book })))
    await click('[data-test="remove-book"]')
    await click('[data-test="close"]')
    expect(composer.target).not.toBeNull()
  })

  it('本の付いた形で開くと本を出し、触らずに閉じるときは確かめない', async () => {
    vi.mocked(postsApi.createPost).mockResolvedValue(post())
    const { composer, type, open } = await setup()
    await open(() => composer.openNew({ book }))
    expect(body().get('[data-test="attached-book"]').text()).toContain(book.title)

    await click('[data-test="close"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openNew({ book }))
    await type('本文')
    await body().get('form').trigger('submit')
    await flushPromises()
    expect(postsApi.createPost).toHaveBeenCalledWith({
      content: '本文',
      bookId: 7,
      requestKey: expect.stringMatching(/^[0-9a-f]{32}$/),
    })

    // 次にふつうに開いたときは、本は付いていない
    await open(() => composer.openNew())
    expect(body().find('[data-test="attached-book"]').exists()).toBe(false)
  })

  it('本文と注意書きを入れて開ける。触らずに閉じるときは確かめない', async () => {
    const { composer, open, textareaValue } = await setup()
    await open(() => composer.openNew({ book, content: 'よかった', notice: '見えます' }))

    expect(textareaValue()).toBe('よかった')
    expect(body().get('[data-test="notice"]').text()).toBe('見えます')
    await click('[data-test="close"]')
    expect(composer.target).toBeNull()

    await open(() => composer.openNew())
    expect(textareaValue()).toBe('')
    expect(body().find('[data-test="notice"]').exists()).toBe(false)
  })

  it('送っているあいだは閉じない', async () => {
    vi.mocked(postsApi.createPost).mockReturnValue(new Promise(() => {}))
    const { composer, type, open } = await setup()
    await open(() => composer.openNew())
    await type('本文')
    await body().get('form').trigger('submit')
    await flushPromises()

    await click('[data-test="close"]')

    expect(composer.target).not.toBeNull()
  })

  it('投稿できたら閉じる', async () => {
    vi.mocked(postsApi.createPost).mockResolvedValue(post())
    const { composer, type, open } = await setup()
    await open(() => composer.openNew())
    await type('本文')

    await body().get('form').trigger('submit')
    await flushPromises()

    expect(composer.target).toBeNull()
  })
})
