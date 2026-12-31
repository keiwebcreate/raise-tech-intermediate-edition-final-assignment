import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AttachedVideo from '@/features/posts/AttachedVideo.vue'
import type { AttachedVideo as Video } from '@/features/posts/useVideoAttachment'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { mountPart } from './mountPosts'

const video = (values: Partial<Video> = {}): Video => ({
  url: 'blob:sample',
  key: null,
  status: 'uploading',
  progress: 45,
  ...values,
})
const ready = () => video({ status: 'ready', key: 'tmp/1/a.mp4', progress: 100 })

describe('AttachedVideo（付ける動画の見本）', () => {
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function setup(values: { video?: Video; isNew?: boolean; posting?: boolean } = {}) {
    const { wrapper } = await mountPart(AttachedVideo, {
      video: video(),
      isNew: true,
      posting: false,
      ...values,
    })
    const status = () => wrapper.get('[data-test="video-status"]')
    const bar = () => wrapper.find('[role="progressbar"][aria-label="動画の送信の進み具合"]')
    const remove = () => wrapper.get('[data-test="remove-video"]')
    const retry = () => wrapper.find('[data-test="retry-video"]')
    return { wrapper, status, bar, remove, retry }
  }

  it('見本は、音を出さず、再生のボタンも自動の再生もない', async () => {
    const { wrapper } = await setup()
    const preview = wrapper.get<HTMLVideoElement>('video')

    expect(preview.attributes('aria-label')).toBe('選んだ動画')
    expect(preview.attributes('src')).toBe('blob:sample')
    expect(preview.attributes('preload')).toBe('metadata')
    expect(preview.attributes()).toHaveProperty('playsinline')
    expect(preview.element.muted || preview.element.hasAttribute('muted')).toBe(true)
    expect(preview.attributes()).not.toHaveProperty('controls')
    expect(preview.attributes()).not.toHaveProperty('autoplay')
  })

  it.each<[string, Video, boolean, boolean, string]>([
    ['checking', video({ status: 'checking', progress: 0 }), true, false, '動画を確かめています'],
    ['uploading', video(), true, false, '動画を送信しています'],
    ['ready（新しい動画）', ready(), true, false, '動画の準備ができました'],
    [
      'ready（新しい動画・投稿中）',
      ready(),
      true,
      true,
      '動画を確かめています。数秒かかることがあります',
    ],
    ['ready（はじめから付いている）', ready(), false, false, ''],
    ['ready（はじめから付いている・投稿中）', ready(), false, true, ''],
    ['failed', video({ status: 'failed' }), true, false, ''],
    ['rejected', video({ status: 'rejected', key: null }), true, false, ''],
  ])('%s の状態の文', async (_name, target, isNew, posting, text) => {
    const { status } = await setup({ video: target, isNew, posting })

    expect(status().attributes('role')).toBe('status')
    expect(status().text()).toBe(text)
  })

  it('状態の文の場所は置いたままで、中だけを替える', async () => {
    const { wrapper, status } = await setup({ video: video({ status: 'failed' }) })
    const element = status().element

    await wrapper.setProps({ video: video() })
    expect(status().element).toBe(element)
    await wrapper.setProps({ video: ready() })
    expect(status().element).toBe(element)
  })

  it('送っている間は、％を状態の文の外に出し、名前と値のある棒を出す', async () => {
    const { wrapper, status, bar } = await setup()

    expect(wrapper.text()).toContain('45%')
    expect(status().text()).not.toContain('%')
    expect(bar().attributes('aria-valuenow')).toBe('45')

    await wrapper.setProps({ video: video({ progress: 80 }) })

    expect(wrapper.text()).toContain('80%')
    expect(status().text()).toBe('動画を送信しています')
    expect(bar().attributes('aria-valuenow')).toBe('80')
  })

  it('確かめている間の棒は、割合がない', async () => {
    const { wrapper, bar } = await setup({ video: video({ status: 'checking', progress: 0 }) })

    expect(bar().exists()).toBe(true)
    expect(bar().attributes('aria-valuenow')).toBeUndefined()
    expect(wrapper.text()).not.toContain('%')
  })

  it.each(['ready', 'failed', 'rejected'] as const)('%s では、％も棒も出さない', async (state) => {
    const { wrapper, bar } = await setup({ video: video({ status: state }) })

    expect(wrapper.find('[data-test="remove-video"]').exists()).toBe(true)
    expect(bar().exists()).toBe(false)
    expect(wrapper.text()).not.toContain('%')
  })

  it('failed は、失敗の文と「もう一度送る」を出し、押すと1回知らせる', async () => {
    const { wrapper, retry } = await setup({ video: video({ status: 'failed' }) })

    expect(wrapper.get('[role="alert"]').text()).toContain('動画の送信に失敗しました')
    expect(retry().text()).toBe('もう一度送る')

    await retry().trigger('click')
    await flushPromises()

    expect(wrapper.emitted('retry')).toHaveLength(1)
    expect(wrapper.emitted('remove')).toBeUndefined()
  })

  it.each(['checking', 'uploading', 'ready', 'rejected'] as const)(
    '%s では、失敗の文も「もう一度送る」もない',
    async (state) => {
      const { wrapper, retry } = await setup({ video: video({ status: state }) })

      expect(wrapper.find('[data-test="remove-video"]').exists()).toBe(true)
      expect(retry().exists()).toBe(false)
      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('動画の送信に失敗しました')
    },
  )

  it('「動画を外す」を押すと1回知らせる', async () => {
    const { wrapper, remove } = await setup()

    expect(remove().attributes('aria-label')).toBe('動画を外す')
    await remove().trigger('click')

    expect(wrapper.emitted('remove')).toHaveLength(1)
    expect(wrapper.emitted('retry')).toBeUndefined()
  })

  it('投稿を送っている間は、外せない', async () => {
    const { wrapper, remove } = await setup({ video: ready(), posting: true })

    expect(remove().attributes('disabled')).toBeDefined()
    await remove().trigger('click')

    expect(wrapper.emitted('remove')).toBeUndefined()
  })

  it('focusRemove で「動画を外す」にフォーカスする', async () => {
    const { wrapper, remove } = await setup()
    expect(document.activeElement).not.toBe(remove().element)

    ;(wrapper.vm as unknown as { focusRemove: () => void }).focusRemove()
    await flushPromises()

    expect(document.activeElement).toBe(remove().element)
  })

  it('読めない見本は文言にする。外すことはできる', async () => {
    const { wrapper, remove } = await setup({ video: ready() })

    await wrapper.get('video').trigger('error')

    expect(wrapper.text()).toContain('動画を表示できません')
    await remove().trigger('click')
    expect(wrapper.emitted('remove')).toHaveLength(1)
  })
})
