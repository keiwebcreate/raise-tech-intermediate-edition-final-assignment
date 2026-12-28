import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EventFields from '../EventFields.vue'
import type { EventFormFields } from '../eventForm'
import { fields, dt } from './formFixtures'
import { mountPart } from '../../posts/__tests__/mountPosts'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'

describe('EventFields', () => {
  beforeEach(() => {
    stubBrowserForVuetify()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  async function setup(values: Partial<EventFormFields> = {}, errors: Record<string, string> = {}) {
    const { wrapper } = await mountPart(EventFields, {
      modelValue: fields(values),
      errors,
      disabled: false,
    })
    await wrapper.setProps({
      'onUpdate:modelValue': (value: EventFormFields) => {
        void wrapper.setProps({ modelValue: value })
      },
    })
    const input = (name: string) => wrapper.get<HTMLInputElement>(`input[name="event.${name}"]`)
    const selects = () => {
      const found = wrapper.findAllComponents({ name: 'VSelect' })
      expect(found).toHaveLength(6)
      return found
    }
    return { wrapper, input, selects }
  }

  it('日時は日付3つと、時・分6つ。選択肢は時00〜23と分00〜55の5分刻み', async () => {
    const { wrapper, input, selects } = await setup()
    for (const name of ['startsAt', 'endsAt', 'deadlineAt']) {
      expect(input(name).attributes('type')).toBe('date')
      expect(input(name).attributes('max')).toBe('9999-12-31')
    }
    expect(wrapper.findAll('input[type="date"]')).toHaveLength(3)
    selects().forEach((select, index) => {
      expect(select.props('items')).toEqual(
        Array.from({ length: index % 2 === 0 ? 24 : 12 }, (_, n) =>
          String(index % 2 === 0 ? n : n * 5).padStart(2, '0'),
        ),
      )
    })
    expect(input('capacity').attributes('type')).toBe('text')
    expect(input('capacity').attributes('inputmode')).toBe('numeric')
  })

  it('開始を変えるたび、未操作の終了の日付と締め切りの日時が追従する', async () => {
    const { input, selects } = await setup({ ends: dt('', '', ''), deadline: dt('', '', '') })
    await input('startsAt').setValue('2027-02-02')
    await selects()[0]!.setValue('09')
    await selects()[1]!.setValue('05')
    await flushPromises()
    expect(input('endsAt').element.value).toBe('2027-02-02')
    expect(input('deadlineAt').element.value).toBe('2027-02-02')
    expect(selects().map((s) => s.props('modelValue'))).toEqual(['09', '05', '', '', '09', '05'])
    await input('startsAt').setValue('2027-02-03')
    expect(input('endsAt').element.value).toBe('2027-02-03')
    expect(input('deadlineAt').element.value).toBe('2027-02-03')
  })

  it('終了の日付を触ったら、空に戻しても追従しない', async () => {
    const { input, selects } = await setup()
    await input('endsAt').setValue('2027-01-11')
    await input('endsAt').setValue('')
    await input('startsAt').setValue('2027-02-02')
    await selects()[0]!.setValue('09')
    expect(input('endsAt').element.value).toBe('')
    expect(selects()[2]!.props('modelValue')).toBe('16')
  })

  it.each(['日付', '時', '分'])(
    '締め切りの%sだけ触って空に戻しても、全体が追従しなくなる',
    async (part) => {
      const { wrapper, input, selects } = await setup()
      if (part === '日付') {
        await input('deadlineAt').setValue('2027-01-08')
        await input('deadlineAt').setValue('')
      } else {
        const select = selects()[part === '時' ? 4 : 5]!
        await select.setValue(part === '時' ? '20' : '30')
        await select.setValue('')
      }
      const before = { ...(wrapper.props('modelValue') as EventFormFields).deadline }
      await input('startsAt').setValue('2027-02-02')
      await selects()[0]!.setValue('09')
      await selects()[1]!.setValue('05')
      expect((wrapper.props('modelValue') as EventFormFields).deadline).toEqual(before)
    },
  )

  it('場所を往復しても入力が残り、選んだ欄だけ出す', async () => {
    const { wrapper, input } = await setup()
    await input('venue').setValue('会場の文字')
    await wrapper.get('input[name="event.locationType"][value="online"]').setValue()
    expect(wrapper.find('input[name="event.venue"]').exists()).toBe(false)
    await input('onlineUrl').setValue('https://meet.example/a')
    await wrapper.get('input[name="event.locationType"][value="venue"]').setValue()
    expect(input('venue').element.value).toBe('会場の文字')
    expect(wrapper.find('input[name="event.onlineUrl"]').exists()).toBe(false)
    await wrapper.get('input[name="event.locationType"][value="online"]').setValue()
    expect(input('onlineUrl').element.value).toBe('https://meet.example/a')
  })

  it('題名は空白を除き、絵文字を1文字として0/50から数える', async () => {
    const { wrapper, input } = await setup({ title: '' })
    expect(wrapper.get('[data-test="title-count"]').text()).toBe('0/50')
    await input('title').setValue('　📚📚\n')
    expect(wrapper.get('[data-test="title-count"]').text()).toBe('2/50')
  })

  it.each(['title', 'startsAt', 'endsAt', 'venue', 'onlineUrl', 'capacity', 'deadlineAt'])(
    '%s の誤りはその欄に結びつき、1つだけ表示する',
    async (name) => {
      const message = `${name}の誤り`
      const { wrapper, input } = await setup(
        { locationType: name === 'onlineUrl' ? 'online' : 'venue' },
        { [`event.${name}`]: message },
      )
      const ids = input(name).attributes('aria-describedby')?.split(' ') ?? []
      const descriptions = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
      expect(descriptions).toContain(message)
      expect(wrapper.text().split(message)).toHaveLength(2)
      expect(
        input(name).element.compareDocumentPosition(
          document.getElementById(
            ids.find((id) => document.getElementById(id)?.textContent?.includes(message)) ?? '',
          )!,
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    },
  )

  it('送信中はすべての入力を無効にする', async () => {
    const { wrapper, selects } = await setup()
    await wrapper.setProps({ disabled: true })
    for (const input of wrapper.findAll('input:not([type="hidden"])'))
      expect(input.attributes('disabled')).toBeDefined()
    for (const select of selects()) expect(select.props('disabled')).toBe(true)
  })

  it('編集では開始の日付・時・分を変えても終了と締め切りは動かない', async () => {
    const { wrapper, input, selects } = await setup()
    await wrapper.setProps({ editing: true })
    await input('startsAt').setValue('2027-01-11')
    await selects()[0]!.setValue('09')
    await selects()[1]!.setValue('30')
    await flushPromises()
    expect((wrapper.props('modelValue') as EventFormFields).starts).toEqual(
      dt('2027-01-11', '09', '30'),
    )
    expect((wrapper.props('modelValue') as EventFormFields).ends).toEqual(dt('2027-01-10', '16'))
    expect((wrapper.props('modelValue') as EventFormFields).deadline).toEqual(
      dt('2027-01-09', '23', '55'),
    )
  })

  it('オンラインの URL はブラウザに覚えさせない', async () => {
    const { input } = await setup({ locationType: 'online' })
    expect(input('onlineUrl').attributes('autocomplete')).toBe('off')
  })
})
