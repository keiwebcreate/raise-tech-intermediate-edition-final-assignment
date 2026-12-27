import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import BookshelfEntryDialog from '@/features/bookshelf/BookshelfEntryDialog.vue'
import * as bookshelfApi from '@/features/bookshelf/bookshelfApi'
import { useReadSuggestionStore } from '@/features/bookshelf/readSuggestionStore'
import { createAppVuetify } from '@/plugins/vuetify'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { book, entry } from '../../books/__tests__/fixtures'

vi.mock('@/features/bookshelf/bookshelfApi')

const body = () => new DOMWrapper(document.body)

async function open(current: bookshelfApi.BookshelfEntry | null = null) {
  const pinia = createPinia()
  const wrapper = mount(BookshelfEntryDialog, {
    props: { target: { book, entry: current } },
    global: { plugins: [pinia, createAppVuetify()] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, snackbar: useSnackbarStore(pinia), suggestion: useReadSuggestionStore(pinia) }
}

async function click(selector: string) {
  await body().get(selector).trigger('click')
  await flushPromises()
}
const choose = async (name: string, value: string) => {
  await body().get(`input[name="${name}"][value="${value}"]`).setValue()
}
const review = () => body().get<HTMLTextAreaElement>('textarea[name="review"]')
const submit = async () => {
  await body().get('form').trigger('submit')
  await flushPromises()
}

describe('本棚の記録のモーダル（M-04）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue(entry())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('新しい記録は、状態が空・公開は「公開」で開き、星と「本棚から外す」は出さない', async () => {
    await open()

    expect(body().get('[role="dialog"]').text()).toContain(book.title)
    const checked = body()
      .findAll<HTMLInputElement>('input[type="radio"]')
      .filter((radio) => radio.element.checked)
      .map((radio) => `${radio.element.name}=${radio.element.value}`)
    expect(checked).toEqual(['isPublic=true'])
    expect(body().find('input[name="rating"]').exists()).toBe(false)
    expect(body().find('[data-test="remove"]').exists()).toBe(false)
  })

  it.each([
    ['本棚にない本を「読了」で入れたら、おすすめする', null, 'read', true],
    ['読書中から「読了」にしたら、おすすめする', 'reading', 'read', true],
    ['読みたいから「読了」にしたら、おすすめする', 'want_to_read', 'read', true],
    ['もともと読了の記録を直したら、おすすめしない', 'read', 'read', false],
    ['「読書中」にしただけなら、おすすめしない', null, 'reading', false],
  ] as const)('%s', async (_name, before, after, suggested) => {
    const saved = entry({ status: after })
    vi.mocked(bookshelfApi.saveEntry).mockResolvedValue(saved)
    const { suggestion } = await open(before && entry({ status: before }))

    await choose('status', after)
    await submit()

    expect(suggestion.entry).toEqual(suggested ? saved : null)
  })

  it('保存に失敗したら、おすすめしない', async () => {
    vi.mocked(bookshelfApi.saveEntry).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE),
    )
    const { suggestion } = await open()

    await choose('status', 'read')
    await submit()

    expect(suggestion.entry).toBeNull()
  })

  it('状態を選ばないと、API を呼ばずに文言を出す', async () => {
    await open()

    await submit()

    expect(bookshelfApi.saveEntry).not.toHaveBeenCalled()
    expect(body().text()).toContain('状態を選んでください')
  })

  it('読了にすると星を付けられ、保存すると知らせる', async () => {
    const { wrapper, snackbar } = await open()

    await choose('status', 'read')
    await choose('rating', '4')
    await review().setValue('よかった')
    await choose('isPublic', 'false')
    await submit()

    expect(bookshelfApi.saveEntry).toHaveBeenCalledWith(book.id, {
      status: 'read',
      rating: 4,
      review: 'よかった',
      isPublic: false,
    })
    expect(wrapper.emitted('saved')).toEqual([[entry()]])
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(snackbar.message).toBe('本棚に保存しました')
  })

  it('記録があれば、今の内容で開く。読了でなくすと、星は送らない', async () => {
    await open(entry({ status: 'read', rating: 5, review: '前の感想', isPublic: false }))
    expect(review().element.value).toBe('前の感想')

    await choose('status', 'reading')
    expect(body().find('input[name="rating"]').exists()).toBe(false)
    await submit()

    expect(bookshelfApi.saveEntry).toHaveBeenCalledWith(book.id, {
      status: 'reading',
      rating: null,
      review: '前の感想',
      isPublic: false,
    })
  })

  it('「星を消す」で、星なしにできる', async () => {
    await open(entry({ status: 'read', rating: 5 }))

    await click('[data-test="clear-rating"]')
    await submit()

    expect(bookshelfApi.saveEntry).toHaveBeenCalledWith(
      book.id,
      expect.objectContaining({ rating: null }),
    )
  })

  it.each([
    ['あ'.repeat(979), '残り 21', false, false],
    ['あ'.repeat(980), '残り 20', true, false],
    ['🍎'.repeat(1000), '残り 0', true, false],
    ['あ'.repeat(1001), '残り -1', false, true],
  ])('感想の残りの文字数（%#）', async (text, remaining, warning, over) => {
    await open(entry())

    await review().setValue(text)

    const count = body().get('[data-test="remaining"]')
    expect(count.text()).toBe(remaining)
    expect(count.classes('warning')).toBe(warning)
    expect(count.classes('over')).toBe(over)
    expect(body().get('button[type="submit"]').attributes('disabled') !== undefined).toBe(over)
  })

  it('項目の誤りは欄の下に出し、入力は消さない', async () => {
    vi.mocked(bookshelfApi.saveEntry).mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', '確認してください', {
        rating: '星は1〜5で選んでください',
        isPublic: '公開か自分だけかを選んでください',
      }),
    )
    const { wrapper } = await open(entry({ status: 'read' }))
    await review().setValue('長い感想')

    await submit()

    expect(body().text()).toContain('星は1〜5で選んでください')
    expect(body().text()).toContain('公開か自分だけかを選んでください')
    expect(review().element.value).toBe('長い感想')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it.each([
    [500, '保存に失敗しました。時間をおいて再度お試しください'],
    [null, NETWORK_ERROR_MESSAGE],
  ])('status %s の失敗では「%s」', async (status, message) => {
    vi.mocked(bookshelfApi.saveEntry).mockRejectedValue(
      new ApiError(status, 'X', NETWORK_ERROR_MESSAGE),
    )
    await open(entry())

    await submit()

    expect(body().get('[role="alert"]').text()).toContain(message)
  })

  it('「本棚から外す」は、確かめてから外す', async () => {
    vi.mocked(bookshelfApi.removeEntry).mockResolvedValue()
    const { wrapper, snackbar } = await open(entry())

    await click('[data-test="remove"]')
    expect(bookshelfApi.removeEntry).not.toHaveBeenCalled()
    expect(body().text()).toContain('本棚から外しますか？ 星と感想も消えます')

    await click('[data-test="confirm"]')

    expect(bookshelfApi.removeEntry).toHaveBeenCalledWith(book.id)
    expect(wrapper.emitted('removed')).toEqual([[book.id]])
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(snackbar.message).toBe('本棚から外しました')
  })

  it('保存しているあいだは、「本棚から外す」を押せない', async () => {
    vi.mocked(bookshelfApi.saveEntry).mockReturnValue(new Promise(() => {}))
    await open(entry())

    await submit()

    expect(body().get('[data-test="remove"]').attributes('disabled')).toBeDefined()
  })

  describe('表紙', () => {
    const saved = 'http://127.0.0.1:9091/covers/old.webp'
    const uploaded = {
      key: `tmp/1/${'a'.repeat(32)}.webp`,
      url: 'http://127.0.0.1:9091/tmp/1/a.webp',
    }

    const image = () => body().find('[role="dialog"] .cover img')
    const button = (name: string) => body().find(`[data-test="cover-${name}"]`)
    const photo = (size = 100) =>
      new File([new Uint8Array(size)], 'photo.jpg', { type: 'image/jpeg' })

    // jsdom はファイルを選べないので、選ばれた中身を入れてから change を起こす
    async function pick(file: File) {
      const input = body().get<HTMLInputElement>('input[type="file"]')
      Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
      await input.trigger('change')
      await flushPromises()
    }

    beforeEach(() => {
      vi.mocked(bookshelfApi.uploadCover).mockResolvedValue(uploaded)
    })

    it('表紙がなければ色カードと「表紙を付ける」。選べるのは JPEG・PNG・WebP', async () => {
      await open(entry())

      expect(image().exists()).toBe(false)
      expect(button('add').text()).toBe('表紙を付ける')
      expect(button('remove').exists()).toBe(false)
      expect(body().get('input[type="file"]').attributes('accept')).toBe(
        'image/jpeg,image/png,image/webp',
      )
    })

    it('画像を選ぶと送って見本を出し、保存すると記録に付ける', async () => {
      await open(entry())
      const file = photo()

      await pick(file)

      expect(bookshelfApi.uploadCover).toHaveBeenCalledWith(file)
      expect(image().attributes('src')).toBe(uploaded.url)
      expect(button('change').text()).toBe('表紙を変える')
      expect(bookshelfApi.saveEntry).not.toHaveBeenCalled()
      await submit()
      expect(bookshelfApi.saveEntry).toHaveBeenCalledWith(
        book.id,
        expect.objectContaining({ coverKey: uploaded.key }),
      )
    })

    it('付いている表紙を外すと色カードに戻り、保存すると外す', async () => {
      await open(entry({ coverUrl: saved }))
      expect(image().attributes('src')).toBe(saved)
      expect(button('change').exists()).toBe(true)

      await click('[data-test="cover-remove"]')

      expect(image().exists()).toBe(false)
      expect(button('add').exists()).toBe(true)
      await submit()
      expect(bookshelfApi.saveEntry).toHaveBeenCalledWith(
        book.id,
        expect.objectContaining({ coverKey: null }),
      )
    })

    it('表紙を変えていなければ、coverKey は送らない', async () => {
      await open(entry({ coverUrl: saved }))

      await submit()

      const sent = vi.mocked(bookshelfApi.saveEntry).mock.calls[0]![1]
      expect(sent).not.toHaveProperty('coverKey')
    })

    it('選んだ表紙を、保存の前に外せる（もとが色カードなら、coverKey は送らない）', async () => {
      await open(entry())
      await pick(photo())

      await click('[data-test="cover-remove"]')
      await submit()

      expect(vi.mocked(bookshelfApi.saveEntry).mock.calls[0]![1]).not.toHaveProperty('coverKey')
    })

    it('5MB を超える画像は、送らずに文言を出す', async () => {
      await open(entry())

      await pick(photo(5 * 1024 * 1024 + 1))

      expect(bookshelfApi.uploadCover).not.toHaveBeenCalled()
      expect(body().text()).toContain('画像は5MBまでです')
    })

    it.each([
      [
        new ApiError(422, 'VALIDATION_ERROR', '確認してください', {
          file: 'JPEG・PNG・WebP の画像を選んでください',
        }),
        'JPEG・PNG・WebP の画像を選んでください',
      ],
      [new ApiError(500, 'INTERNAL_ERROR', 'x'), '画像の送信に失敗しました'],
      // 送る途中で通信が切れたとき（返事がない）も、表紙の文言にする（book.md 6章）
      [new ApiError(null, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE), '画像の送信に失敗しました'],
    ])('送るのに失敗したら、文言を出して今の表紙のままにする（%#）', async (error, message) => {
      vi.mocked(bookshelfApi.uploadCover).mockRejectedValue(error)
      await open(entry({ coverUrl: saved }))

      await pick(photo())

      expect(body().get('[data-test="cover-error"]').text()).toBe(message)
      expect(image().attributes('src')).toBe(saved)
    })

    it('送っているあいだは、保存も外すのも押せない', async () => {
      vi.mocked(bookshelfApi.uploadCover).mockReturnValue(new Promise(() => {}))
      await open(entry())

      await pick(photo())

      expect(body().get('button[type="submit"]').attributes('disabled')).toBeDefined()
      expect(body().get('[data-test="remove"]').attributes('disabled')).toBeDefined()
      await submit()
      expect(bookshelfApi.saveEntry).not.toHaveBeenCalled()
    })

    it('閉じて開き直したあとに届いた返事は、使わない', async () => {
      let arrive: (value: typeof uploaded) => void = () => {}
      vi.mocked(bookshelfApi.uploadCover).mockReturnValue(
        new Promise((resolve) => (arrive = resolve)),
      )
      const { wrapper } = await open(entry())
      await pick(photo())

      await wrapper.setProps({ target: null })
      await wrapper.setProps({ target: { book, entry: entry() } })
      arrive(uploaded)
      await flushPromises()

      expect(image().exists()).toBe(false)
      expect(body().get('button[type="submit"]').attributes('disabled')).toBeUndefined()
    })

    it('表紙を変えただけでも、閉じるときに確かめる', async () => {
      const { wrapper } = await open(entry())
      await pick(photo())

      await click('[data-test="close"]')

      expect(wrapper.emitted('close')).toBeUndefined()
      expect(body().text()).toContain('編集内容を破棄しますか？')
    })

    it('一時置き場の期限が切れていたら（coverKey の誤り）、文言を出す', async () => {
      vi.mocked(bookshelfApi.saveEntry).mockRejectedValue(
        new ApiError(422, 'VALIDATION_ERROR', '確認してください', {
          coverKey: '画像・動画が見つかりません。選び直してください',
        }),
      )
      await open(entry())
      await pick(photo())

      await submit()

      expect(body().get('[data-test="cover-error"]').text()).toBe(
        '画像・動画が見つかりません。選び直してください',
      )
    })
  })

  it('何も変えていなければ、すぐ閉じる', async () => {
    const { wrapper } = await open(entry())

    await click('[data-test="close"]')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('入力があるまま閉じるときは、確かめる', async () => {
    const { wrapper } = await open(entry())
    await review().setValue('書きかけ')

    await click('[data-test="close"]')

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(body().text()).toContain('編集内容を破棄しますか？')

    await click('[data-test="confirm"]')

    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(bookshelfApi.saveEntry).not.toHaveBeenCalled()
  })
})
