import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountPart } from '@/features/posts/__tests__/mountPosts'
import { stubBrowserForVuetify } from '@/shared/__tests__/browserStubs'
import ArticleBlockEditor from '../ArticleBlockEditor.vue'
import { draftBlocks } from './fixtures'
import { checkArticleRenderErrors } from './renderErrors'

describe('記事のブロック1つの入力', () => {
  checkArticleRenderErrors()
  beforeEach(() => stubBrowserForVuetify())
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)
  const props = (index = 1) => ({
    block: draftBlocks()[index]!,
    index,
    last: false,
    disabled: false,
    pickDisabled: false,
    showControls: true,
  })

  it.each([
    [0, '見出し', 'input', '見出し'],
    [1, '段落', 'textarea', '段落'],
    [2, '引用', 'textarea', '引用'],
    [3, '箇条書き', 'textarea', ' 一つ目 \n\n 二つ目 '],
    [4, '画像', 'input', '説明'],
  ])('%s：%s の欄・読み上げ名と変更の知らせ', async (index, label, tag, value) => {
    const { wrapper } = await mountPart(ArticleBlockEditor, props(index))
    const group = wrapper.get('[data-test="block-editor"]')
    expect(group.attributes('role')).toBe('group')
    expect(group.attributes('aria-label')).toBe(`${label}（${index + 1}番目）`)
    expect(group.attributes('data-block-id')).toBe(String(draftBlocks()[index]!.id))
    const input = wrapper.get<HTMLInputElement>(`${tag}:not([type="hidden"])`)
    expect(input.element.value).toBe(value)
    expect(input.attributes('name')).toBe(index === 4 ? undefined : `blocks.${index}`)
    await input.setValue('書き直し')
    expect(wrapper.emitted('update')?.at(-1)).toEqual(['書き直し'])
    await input.trigger('focusin')
    expect(wrapper.emitted('activate')).toBeTruthy()
    expect(index !== 3 || input.attributes('placeholder') === '1行に1つずつ書く').toBe(true)
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('remove')).toBeUndefined()
    expect(wrapper.emitted('move')).toBeUndefined()
  })
  it('端の矢印を止め、動く矢印と削除は指定の emit を出す', async () => {
    const { wrapper } = await mountPart(ArticleBlockEditor, { ...props(0), last: false })
    expect(wrapper.get('[data-test="move-up"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-test="move-down"]').trigger('click')
    expect(wrapper.emitted('move')).toEqual([[1]])
    await wrapper.setProps({ index: 1, last: true })
    expect(wrapper.get('[data-test="move-down"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-test="move-up"]').trigger('click')
    expect(wrapper.emitted('move')?.at(-1)).toEqual([-1])
    await wrapper.get('[data-test="remove-block"]').trigger('click')
    expect(wrapper.emitted('remove')).toHaveLength(1)
  })
  it('showControls が偽なら操作を見せず、真にすると3つとも出す', async () => {
    const { wrapper } = await mountPart(ArticleBlockEditor, { ...props(), showControls: false })
    for (const name of ['move-up', 'move-down', 'remove-block']) {
      const control = wrapper.find(`[data-test="${name}"]`)
      expect(control.exists() && control.isVisible()).toBe(false)
    }
    await wrapper.setProps({ showControls: true })
    for (const name of ['move-up', 'move-down', 'remove-block'])
      expect(wrapper.get(`[data-test="${name}"]`).isVisible()).toBe(true)
  })
  it('画像のエラーを優先し、読めない見本でも画像選び直しと説明は残す', async () => {
    const block = draftBlocks()[4]!
    if (block.type !== 'image') throw new Error('画像の見本')
    block.slot.error = '画像の送信に失敗しました'
    const { wrapper } = await mountPart(ArticleBlockEditor, {
      ...props(4),
      block,
      error: 'サーバーの誤り',
    })
    expect(wrapper.get('[role="alert"]').text()).toBe('画像の送信に失敗しました')
    await wrapper.get('img').trigger('error')
    expect(wrapper.text()).toContain('画像を表示できません')
    await wrapper.get('[data-test="pick-block-image"]').trigger('click')
    expect(wrapper.emitted('pick')).toHaveLength(1)
    expect(wrapper.find('input').exists()).toBe(true)
    await wrapper.setProps({
      block: { ...block, slot: { ...block.slot, uploading: true, error: '' } },
    })
    await flushPromises()
    expect(wrapper.find('[aria-busy="true"]').exists()).toBe(true)
    expect(wrapper.get('[role="alert"]').text()).toBe('サーバーの誤り')
  })
  it('文字の欄の下にサーバーの誤りを出し、disabled で入力・操作を止める', async () => {
    const { wrapper } = await mountPart(ArticleBlockEditor, {
      ...props(),
      error: '見出しは100文字以内で入力してください',
      disabled: true,
    })
    expect(wrapper.text()).toContain('見出しは100文字以内で入力してください')
    expect(wrapper.get('textarea').attributes('disabled')).toBeDefined()
    for (const name of ['move-up', 'move-down', 'remove-block'])
      expect(wrapper.get(`[data-test="${name}"]`).attributes('disabled')).toBeDefined()
  })
})
