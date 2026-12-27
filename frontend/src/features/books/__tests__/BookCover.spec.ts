import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import BookCover from '@/features/books/BookCover.vue'

const url = 'http://127.0.0.1:9091/covers/a.webp'

describe('本の表紙', () => {
  it('画像がなければ、題名入りの色カード', () => {
    const wrapper = mount(BookCover, { props: { title: '星を継ぐもの' } })

    expect(wrapper.text()).toBe('星を継ぐもの')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('画像があれば画像を出す（題名はとなりに文字で出すので、読み上げない）', () => {
    const wrapper = mount(BookCover, { props: { title: '星を継ぐもの', imageUrl: url } })

    expect(wrapper.get('img').attributes()).toMatchObject({ src: url, alt: '' })
    expect(wrapper.text()).toBe('')
  })

  it('画像が読めなければ色カードに戻し、次の画像はまた出す', async () => {
    const wrapper = mount(BookCover, { props: { title: '星を継ぐもの', imageUrl: url } })

    await wrapper.get('img').trigger('error') // 期限付き URL は1時間で切れる
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toBe('星を継ぐもの')

    await wrapper.setProps({ imageUrl: `${url}?again` })
    expect(wrapper.find('img').exists()).toBe(true)
  })
})
