import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'
import PostPlaceField from '@/features/posts/PostPlaceField.vue'
import type { DroppedPlace } from '@/features/posts/placeHint'
import { stubBrowserForVuetify } from '../../../shared/__tests__/browserStubs'
import { body, click } from '../../../shared/__tests__/mountScreen'
import { mountPart } from './mountPosts'
import { approvalGroup, choosePlace, deferred, openGroup, placeCombobox } from './postPlaceHelpers'
import { COPY_MESSAGE } from '../../events/__tests__/copyFixtures'

vi.mock('@/features/groups/groupsApi', () => ({
  fetchPostableGroups: vi.fn<() => Promise<GroupOption[]>>(),
}))

const fetchPlaces = vi.mocked(fetchPostableGroups)
const DROPPED = '「自分のタイムライン」に戻しました。ログインしている人全員が見られます'
const FAILED = 'グループを読み込めませんでした'
const outside = '自分のタイムライン'
const failure = new Error('offline')

describe('PostPlaceField（出す場所、#103）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    fetchPlaces.mockResolvedValue([openGroup, approvalGroup])
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })
  enableAutoUnmount(afterEach)

  describe('はじめから外れている', () => {
    async function droppedSetup(
      initialDropped: DroppedPlace = { from: approvalGroup.name, message: COPY_MESSAGE },
    ) {
      const Host = defineComponent(() => {
        const place = ref<GroupOption | null>(null)
        return () =>
          h(PostPlaceField, {
            modelValue: place.value,
            'onUpdate:modelValue': (value: GroupOption | null) => {
              place.value = value
            },
            initialDropped,
          })
      })
      const mounted = await mountPart(Host)
      return mounted.wrapper.getComponent(PostPlaceField)
    }

    it.each([{ groups: [] }, { groups: [openGroup] }])(
      '候補 $groups でも欄と案内、元の名前を出す',
      async ({ groups }) => {
        fetchPlaces.mockResolvedValue(groups)
        const field = await droppedSetup()
        expect(field.get('[data-test="place-dropped"]').text()).toBe(COPY_MESSAGE)
        expect(field.get('.v-select__selection').text()).toBe(outside)
        expect((field.vm as unknown as { droppedFrom: string }).droppedFrom).toBe(
          approvalGroup.name,
        )
      },
    )

    it.each([true, false])('候補の遅い返事（成功=%s）でも案内が残る', async (success) => {
      const pending = deferred<GroupOption[]>()
      fetchPlaces.mockReturnValue(pending.promise)
      const field = await droppedSetup()
      expect(field.get('[data-test="place-dropped"]').text()).toBe(COPY_MESSAGE)
      if (success) pending.resolve([openGroup])
      else pending.reject(failure)
      await flushPromises()
      expect(field.get('[data-test="place-dropped"]').text()).toBe(COPY_MESSAGE)
      expect(field.get('.v-select__selection').text()).toBe(outside)
    })

    it('グループを選び直せば案内と droppedFrom は消え、外に戻しても復活しない', async () => {
      const field = await droppedSetup()
      expect(field.get('[data-test="place-dropped"]').text()).toBe(COPY_MESSAGE)
      await choosePlace(field, openGroup.name)
      expect(field.find('[data-test="place-dropped"]').exists()).toBe(false)
      expect((field.vm as unknown as { droppedFrom?: string }).droppedFrom).toBeUndefined()
      await choosePlace(field, outside)
      expect(field.find('[data-test="place-dropped"]').exists()).toBe(false)
      expect((field.vm as unknown as { droppedFrom?: string }).droppedFrom).toBeUndefined()
    })

    it('initialDropped なしでは従来どおり案内がない', async () => {
      const { field } = await setup()
      expect(field.find('[data-test="place-dropped"]').exists()).toBe(false)
      expect((field.vm as unknown as { droppedFrom?: string }).droppedFrom).toBeUndefined()
    })
  })

  async function setup(initial: GroupOption | null = null, disabled = false) {
    const Host = defineComponent({
      setup() {
        const place = ref(initial)
        return () =>
          h(PostPlaceField, {
            modelValue: place.value,
            'onUpdate:modelValue': (value: GroupOption | null) => {
              place.value = value
            },
            disabled,
          })
      },
    })
    const mounted = await mountPart(Host)
    const field = mounted.wrapper.getComponent(PostPlaceField)
    const reload = () => (field.vm as unknown as { reload: () => Promise<void> }).reload()
    const selected = () => field.get('.v-select__selection').text()
    return { ...mounted, field, reload, selected }
  }

  it.each([null, openGroup])('読んでいる間：選択=%j', async (initial) => {
    const pending = deferred<GroupOption[]>()
    fetchPlaces.mockReturnValue(pending.promise)
    const { field } = await setup(initial)
    expect(field.find('[role="combobox"]').exists()).toBe(initial !== null)
    expect(field.text()).not.toContain(FAILED)
    expect(field.findAll('.v-select__selection').map((item) => item.text())).toEqual(
      initial ? [initial.name] : [],
    )
    if (initial) {
      await placeCombobox(field).trigger('mousedown')
      await flushPromises()
    }
    expect(
      body()
        .findAll('[role="option"]')
        .map((item) => item.text()),
    ).toEqual(initial ? [outside, initial.name] : [])
    pending.resolve([openGroup])
    await flushPromises()
  })

  it('0件で外なら何も出さない', async () => {
    fetchPlaces.mockResolvedValue([])
    const { field } = await setup()
    expect(field.find('[role="combobox"]').exists()).toBe(false)
    expect(field.text()).toBe('')
  })

  it('外を先頭に、届いた順のグループと承認制の読み上げ・鍵を出す', async () => {
    const { field, selected } = await setup()
    expect(selected()).toBe(outside)
    await placeCombobox(field).trigger('mousedown')
    await flushPromises()
    const options = body().findAll('[role="option"]')
    expect(options.map((item) => item.text())).toEqual([
      outside,
      openGroup.name,
      `${approvalGroup.name}（承認制）`,
    ])
    expect(options[2]!.find('svg').exists()).toBe(true)
  })

  it.each([
    [openGroup, 'ログインしている人全員が見られます'],
    [approvalGroup, 'このグループのメンバーだけが見られます'],
  ] as const)('%s の1行を欄と aria-describedby でつなぐ', async (group, message) => {
    const { field, selected } = await setup(group)
    const ids = placeCombobox(field).attributes('aria-describedby')?.split(/\s+/) ?? []
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.map((id) => document.getElementById(id)?.textContent).join(' ')).toContain(message)
    expect(selected()).toContain(group.name)
    await choosePlace(field, outside)
    expect(field.text()).not.toContain(message)
  })

  it('承認制を選んだあとの表示でも鍵と読み上げの文を出す', async () => {
    const { field, selected } = await setup(approvalGroup)
    expect(selected()).toContain('（承認制）')
    expect(field.get('.v-select__selection').find('svg').exists()).toBe(true)
  })

  it('2つ同時に出しても欄・説明の id が重ならず、それぞれの説明につながる', async () => {
    const Host = defineComponent(
      () => () =>
        h('div', [
          h(PostPlaceField, { modelValue: openGroup }),
          h(PostPlaceField, { modelValue: approvalGroup }),
        ]),
    )
    const { wrapper } = await mountPart(Host)
    const fields = wrapper.findAllComponents(PostPlaceField)
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const [field, message] of [
      [fields[0]!, 'ログインしている人全員が見られます'],
      [fields[1]!, 'このグループのメンバーだけが見られます'],
    ] as const) {
      const described = placeCombobox(field).attributes('aria-describedby')!.split(/\s+/)
      expect(described.map((id) => document.getElementById(id)?.textContent).join(' ')).toContain(
        message,
      )
    }
  })

  it.each([null, openGroup])('はじめの失敗：選択=%j、もう一度読むと復帰', async (initial) => {
    fetchPlaces.mockRejectedValueOnce(failure)
    const { field, selected } = await setup(initial)
    expect(field.text()).toContain(FAILED)
    expect(field.find('[role="combobox"]').exists()).toBe(initial !== null)
    expect(field.findAll('.v-select__selection').map((item) => item.text())).toEqual(
      initial ? [initial.name] : [],
    )
    expect(field.get('[data-test="reload-places"]').text()).toBe('もう一度読み込む')
    await click('[data-test="reload-places"]')
    expect(fetchPlaces).toHaveBeenCalledTimes(2)
    expect(field.text()).not.toContain(FAILED)
    expect(selected()).toContain(initial?.name ?? outside)
  })

  it.each([openGroup, approvalGroup])(
    'reload の失敗は投げず、選んだものを残す：%j',
    async (initial) => {
      const { field, reload, selected } = await setup(initial)
      fetchPlaces.mockRejectedValueOnce(failure)
      await expect(reload()).resolves.toBeUndefined()
      await flushPromises()
      expect(selected()).toContain(initial.name)
      expect(field.text()).toContain(FAILED)
      expect(field.find('[data-test="place-dropped"]').exists()).toBe(false)
    },
  )

  it('外を選んでいるときに reload が失敗したら、欄を隠し再試行のボタンを出す', async () => {
    const { field, reload } = await setup()
    fetchPlaces.mockRejectedValueOnce(failure)
    await expect(reload()).resolves.toBeUndefined()
    await flushPromises()
    expect(field.find('[role="combobox"]').exists()).toBe(false)
    expect(field.text()).toContain(FAILED)
    expect(field.get('[data-test="reload-places"]').text()).toBe('もう一度読み込む')
  })

  it('同じ id の新しい名前と参加方法に入れ替え、見える人の1行も変わる', async () => {
    const { field, reload, selected } = await setup(openGroup)
    const changed = { ...openGroup, name: '新しい読書会', joinPolicy: 'approval' as const }
    fetchPlaces.mockResolvedValueOnce([changed])
    await reload()
    await flushPromises()
    expect(selected()).toContain('新しい読書会')
    expect(selected()).toContain('（承認制）')
    expect(field.text()).toContain('このグループのメンバーだけが見られます')
    expect(field.text()).not.toContain('ログインしている人全員が見られます')
    expect(field.emitted('update:modelValue')?.at(-1)).toEqual([changed])
  })

  it.each([{ remaining: [] }, { remaining: [approvalGroup] }])(
    'reload で外れたとき（残り=$remaining）、0件でも欄と案内を残す',
    async ({ remaining }) => {
      const { field, reload, selected } = await setup(openGroup)
      fetchPlaces.mockResolvedValueOnce(remaining)
      await reload()
      await flushPromises()
      expect(selected()).toBe(outside)
      expect(field.emitted('update:modelValue')?.at(-1)).toEqual([null])
      const message = field.get('[data-test="place-dropped"]')
      expect(message.text()).toBe(DROPPED)
      expect(message.attributes('role')).toBe('status')
    },
  )

  it('外れた案内は、グループを選び直すと消える', async () => {
    const { field, reload } = await setup(openGroup)
    fetchPlaces.mockResolvedValueOnce([approvalGroup])
    await reload()
    await flushPromises()
    expect(field.get('[data-test="place-dropped"]').text()).toBe(DROPPED)
    await choosePlace(field, approvalGroup.name)
    expect(field.find('[data-test="place-dropped"]').exists()).toBe(false)
  })

  it.each([{ remaining: [] }, { remaining: [approvalGroup] }])(
    'はじめから使えないグループは理由も出す（残り=$remaining）',
    async ({ remaining }) => {
      fetchPlaces.mockResolvedValueOnce(remaining)
      const { field, selected } = await setup(openGroup)
      expect(selected()).toBe(outside)
      expect(field.get('[data-test="place-dropped"]').text()).toBe(
        `このグループには投稿できません。${DROPPED}`,
      )
    },
  )

  it.each(['resolve', 'reject'] as const)(
    '続けて読むと、古い返事の %s は最後の選択・案内を変えない',
    async (result) => {
      const { field, reload, selected } = await setup(openGroup)
      const old = deferred<GroupOption[]>()
      const latest = deferred<GroupOption[]>()
      fetchPlaces.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
      const first = reload()
      const second = reload()
      latest.resolve([{ ...openGroup, name: '最新の名前' }])
      await second
      if (result === 'resolve') old.resolve([])
      else old.reject(failure)
      await first
      await flushPromises()
      expect(selected()).toBe('最新の名前')
      expect(field.text()).not.toContain(FAILED)
      expect(field.find('[data-test="place-dropped"]').exists()).toBe(false)
    },
  )

  it('はじめの読み込みより新しい reload の結果を使う', async () => {
    const old = deferred<GroupOption[]>()
    fetchPlaces.mockReturnValueOnce(old.promise)
    const { field, reload, selected } = await setup(openGroup)
    fetchPlaces.mockResolvedValueOnce([{ ...openGroup, name: '最新' }])
    await reload()
    old.resolve([])
    await flushPromises()
    expect(selected()).toBe('最新')
    expect(field.find('[data-test="place-dropped"]').exists()).toBe(false)
  })

  describe('外れたグループの番号（droppedId、#140）', () => {
    const droppedId = (field: { vm: unknown }) => (field.vm as { droppedId?: number }).droppedId

    it('はじめから外れている番号を持ち、選び直すと消える', async () => {
      const Host = defineComponent(() => {
        const place = ref<GroupOption | null>(null)
        return () =>
          h(PostPlaceField, {
            modelValue: place.value,
            'onUpdate:modelValue': (value: GroupOption | null) => {
              place.value = value
            },
            initialDropped: { id: approvalGroup.id, from: approvalGroup.name, message: 'x' },
          })
      })
      const { wrapper } = await mountPart(Host)
      const field = wrapper.getComponent(PostPlaceField)
      expect(droppedId(field)).toBe(approvalGroup.id)
      await choosePlace(field, openGroup.name)
      expect(droppedId(field)).toBeUndefined()
    })

    it('はじめの読み込みで外れたら、そのグループの番号', async () => {
      fetchPlaces.mockResolvedValue([])
      const { field } = await setup(openGroup)
      expect(droppedId(field)).toBe(openGroup.id)
    })

    it('reload で外れたら番号を覚え、選び直すと消える', async () => {
      const { field, reload } = await setup(openGroup)
      expect(droppedId(field)).toBeUndefined()
      fetchPlaces.mockResolvedValueOnce([approvalGroup])
      await reload()
      await flushPromises()
      expect(droppedId(field)).toBe(openGroup.id)
      await choosePlace(field, approvalGroup.name)
      expect(droppedId(field)).toBeUndefined()
    })
  })

  it('disabled のとき欄を押せない', async () => {
    const { field } = await setup(openGroup, true)
    expect(placeCombobox(field).attributes('disabled')).toBeDefined()
  })
})
