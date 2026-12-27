import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { mountPart } from '../../posts/__tests__/mountPosts'
import HashtagText from '../HashtagText.vue'

describe('HashtagText（本文のハッシュタグをリンクにする）', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  it('空白と改行も、本文と一字も違わない', async () => {
    const text = '  読了！\n#読書会　と #SF \n\n#1 おわり  '

    const { wrapper } = await mountPart(HashtagText, { text })

    expect(wrapper.element.parentElement?.textContent).toBe(text)
  })

  it('ハッシュタグは、そろえた言葉の一覧へのリンクになる（見える文字は書いたまま）', async () => {
    const { wrapper } = await mountPart(HashtagText, { text: '#読書会 と ＃ＳＦ' })

    expect(wrapper.findAll('a').map((link) => [link.text(), link.attributes('href')])).toEqual([
      ['#読書会', '/hashtags/%E8%AA%AD%E6%9B%B8%E4%BC%9A'],
      ['＃ＳＦ', '/hashtags/sf'],
    ])
  })

  it('HTML のような文字は、ただの文字として出す', async () => {
    const { wrapper } = await mountPart(HashtagText, { text: '<b>太字</b> #a' })

    expect(document.body.querySelector('b')).toBeNull()
    expect(wrapper.element.parentElement?.textContent).toBe('<b>太字</b> #a')
  })
})
