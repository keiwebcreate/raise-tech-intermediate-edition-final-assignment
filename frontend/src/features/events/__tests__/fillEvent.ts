import type { VueWrapper } from '@vue/test-utils'

// 実際の入力欄から、有効なイベントを入力する。未実装なら欄が見つからず赤になる。
export async function fillEvent(wrapper: Pick<VueWrapper, 'get' | 'findAllComponents'>) {
  await wrapper.get('input[name="event.title"]').setValue('1月の読書会')
  await wrapper.get('input[name="event.startsAt"]').setValue('2027-01-10')
  const selects = wrapper.findAllComponents({ name: 'VSelect' })
  if (selects.length !== 6) throw new Error(`時・分の VSelect は6つ必要（実際 ${selects.length}）`)
  await selects[0]!.setValue('14')
  await selects[1]!.setValue('00')
  await wrapper.get('input[name="event.endsAt"]').setValue('2027-01-10')
  await selects[2]!.setValue('16')
  await selects[3]!.setValue('00')
  await wrapper.get('input[name="event.locationType"][value="online"]').setValue()
  await wrapper.get('input[name="event.onlineUrl"]').setValue('https://meet.example/reading')
  await wrapper.get('input[name="event.capacity"]').setValue('6')
  await wrapper.get('input[name="event.deadlineAt"]').setValue('2027-01-09')
  await selects[4]!.setValue('23')
  await selects[5]!.setValue('55')
}
