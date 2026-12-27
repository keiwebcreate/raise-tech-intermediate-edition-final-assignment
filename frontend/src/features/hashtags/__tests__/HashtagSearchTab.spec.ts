import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as postsApi from '@/features/posts/postsApi'
import { ApiError, NETWORK_ERROR_MESSAGE } from '@/shared/api/errors'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click, mountScreen, nextMillisecond } from '../../../shared/__tests__/mountScreen'
import * as hashtagsApi from '../hashtagsApi'

vi.mock('../hashtagsApi')
vi.mock('@/features/posts/postsApi')

const searchHashtags = vi.mocked(hashtagsApi.searchHashtags)

type Found = Awaited<ReturnType<typeof hashtagsApi.searchHashtags>>
const found = (...names: string[]): Found => ({ items: names.map((name) => ({ name })) })

const PROMPT = 'ハッシュタグを検索できます'
const TOO_LONG = 'ハッシュタグは30文字以内で入力してください'
const PATH = '/search?tab=hashtags'

const box = () => body().get<HTMLInputElement>('input[name="q"]')
async function search(words: string) {
  await box().setValue(words)
  await body().get('form[role="search"]').trigger('submit')
  await flushPromises()
}

describe('HashtagSearchTab（検索の画面の「ハッシュタグ」タブ）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    searchHashtags.mockResolvedValue(found('読書会', 'sf'))
    vi.mocked(postsApi.fetchHashtagPosts).mockResolvedValue({ items: [], nextCursor: null })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('開いただけでは探さず、入力する前の文言を出す', async () => {
    const { wrapper } = await mountScreen(PATH)

    expect(wrapper.text()).toContain('ハッシュタグの名前で探す')
    expect(wrapper.text()).toContain(PROMPT)
    expect(searchHashtags).not.toHaveBeenCalled()
  })

  it('打つのが止まって0.3秒で探し、そろえた言葉を URL に入れる', async () => {
    const { wrapper, router } = await mountScreen(PATH)
    const push = vi.spyOn(router, 'push')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    nextMillisecond()

    await box().setValue('＃ＳＦ')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()

    expect(router.currentRoute.value.query).toEqual({ tab: 'hashtags', q: 'sf' })
    expect(searchHashtags).toHaveBeenCalledTimes(1)
    expect(searchHashtags).toHaveBeenCalledWith('sf')
    expect(box().element.value).toBe('＃ＳＦ') // 欄は打ったまま
    expect(push).not.toHaveBeenCalled()
    expect(wrapper.findAll('[data-test="hashtag"] a').map((link) => link.text())).toEqual([
      '#読書会',
      '#sf',
    ])
    expect(wrapper.text()).not.toContain(PROMPT)
  })

  it('# だけの URL では呼ばない', async () => {
    const { wrapper } = await mountScreen(`${PATH}&q=%23`)

    expect(searchHashtags).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain(PROMPT)
  })

  it('手で作った長い URL の言葉も、そろえてから送る', async () => {
    // サーバーは、そろえる前で280文字を超える言葉を受け付けない
    await mountScreen(`${PATH}&q=${'%23'.repeat(300)}SF`)

    expect(searchHashtags).toHaveBeenCalledWith('sf')
  })

  it('31文字は、欄の下に文言を出して探さず、前の結果も出さない', async () => {
    const { wrapper } = await mountScreen(`${PATH}&q=sf`)
    searchHashtags.mockClear()

    await search('あ'.repeat(31))

    expect(wrapper.text()).toContain(TOO_LONG)
    expect(wrapper.find('[data-test="hashtag"]').exists()).toBe(false)
    expect(searchHashtags).not.toHaveBeenCalled()
  })

  it('先頭の # は数えず、30文字は探す', async () => {
    await mountScreen(PATH)

    await search(`#${'あ'.repeat(30)}`)

    expect(searchHashtags).toHaveBeenCalledWith('あ'.repeat(30))
  })

  it('読み込み中はスケルトン', async () => {
    searchHashtags.mockReturnValue(new Promise(() => {}))

    const { wrapper } = await mountScreen(`${PATH}&q=sf`)

    expect(wrapper.find('.v-skeleton-loader').exists()).toBe(true)
  })

  it('見つからないときは、その言葉を入れた文言', async () => {
    searchHashtags.mockResolvedValue(found())

    const { wrapper } = await mountScreen(`${PATH}&q=nothing`)

    expect(wrapper.get('[role="status"]').text()).toBe(
      '「nothing」に一致するハッシュタグは見つかりませんでした',
    )
  })

  it('失敗は「読み込みに失敗しました」。「もう一度読み込む」で読み直す', async () => {
    searchHashtags.mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', NETWORK_ERROR_MESSAGE))
    const { wrapper } = await mountScreen(`${PATH}&q=sf`)
    expect(wrapper.get('p[role="alert"]').text()).toBe('読み込みに失敗しました')

    await click('[data-test="reload"]')

    expect(searchHashtags).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('#読書会')
  })

  it('前の言葉の返事があとから届いても、使わない', async () => {
    let finish: (reply: Found) => void = () => {}
    searchHashtags.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    searchHashtags.mockResolvedValue(found('新しい'))
    const { wrapper } = await mountScreen(`${PATH}&q=old`)

    await search('new')
    finish(found('古い'))
    await flushPromises()

    expect(wrapper.text()).toContain('#新しい')
    expect(wrapper.text()).not.toContain('#古い')
  })

  it('押すと、そのハッシュタグの投稿一覧へ', async () => {
    const { wrapper, router } = await mountScreen(`${PATH}&q=sf`)

    await wrapper.findAll('[data-test="hashtag"] a')[0]!.trigger('click')

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('hashtag'))
    expect(router.currentRoute.value.params).toEqual({ name: '読書会' })
  })

  it('Enter の押しっぱなしでは、続けて送らない', async () => {
    await mountScreen(`${PATH}&q=sf`)
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      bubbles: true,
      cancelable: true,
    })

    box().element.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
  })
})
