import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PostList from '../PostList.vue'
import InfiniteScroll from '@/shared/InfiniteScroll.vue'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { post } from './fixtures'
import { mountPart } from './mountPosts'
import { openGroup } from './postPlaceHelpers'

describe('PostList（共用の投稿一覧）', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)
  const defaults = {
    status: 'ready',
    items: [],
    emptyText: 'まだ投稿がありません',
    reloadTestId: 'reload-group-posts',
    hasMore: false,
    loadingMore: false,
    moreFailed: false,
  }
  it('読み込み中はスケルトンで、空の文は出さない', async () => {
    const { wrapper } = await mountPart(PostList, { ...defaults, status: 'loading' })
    expect(wrapper.find('.v-skeleton-loader').exists()).toBe(true)
    expect(wrapper.text()).not.toContain(defaults.emptyText)
  })
  it('失敗の文と、指定したボタンから reload を知らせる', async () => {
    const { wrapper } = await mountPart(PostList, { ...defaults, status: 'failed' })
    expect(wrapper.text()).toContain('読み込みに失敗しました')
    await wrapper.get('[data-test="reload-group-posts"]').trigger('click')
    expect(wrapper.emitted('reload')).toHaveLength(1)
  })
  it.each(['まだ投稿がありません', 'まだイベントはありません'])(
    '空の文は %s',
    async (emptyText) => {
      const { wrapper } = await mountPart(PostList, { ...defaults, emptyText })
      expect(wrapper.text()).toContain(emptyText)
      expect(wrapper.find('[data-test="post-group"]').exists()).toBe(false)
    },
  )
  it.each([false, true])('続きの状態を渡し、more を知らせる（失敗=%s）', async (moreFailed) => {
    const { wrapper } = await mountPart(PostList, {
      ...defaults,
      items: [post()],
      hasMore: true,
      loadingMore: true,
      moreFailed,
    })
    const scroll = wrapper.getComponent(InfiniteScroll)
    expect(scroll.props()).toMatchObject({ hasMore: true, loading: true, failed: moreFailed })
    scroll.vm.$emit('load')
    await flushPromises()
    expect(wrapper.emitted('more')).toHaveLength(1)
    expect(wrapper.text()).toContain(post().content)
  })
  it.each([true, false, undefined])('hideGroup=%s をカードへ渡す', async (hideGroup) => {
    const { wrapper } = await mountPart(PostList, {
      ...defaults,
      hideGroup,
      items: [post({ group: openGroup })],
    })
    expect(wrapper.find('[data-test="post-group"]').exists()).toBe(!hideGroup)
    expect(wrapper.text().includes(openGroup.name)).toBe(!hideGroup)
  })
})
