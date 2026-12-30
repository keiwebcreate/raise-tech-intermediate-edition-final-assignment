import type { VueWrapper } from '@vue/test-utils'
import EventFields from '../EventFields.vue'

// 複製した内容には触らず、利用者が日時だけを入れる。
export async function fillCopyTimes(wrapper: VueWrapper) {
  const fields = wrapper.getComponent(EventFields)
  await fields.get('input[name="event.startsAt"]').setValue('2027-01-10')
  const times = fields.findAllComponents({ name: 'VSelect' })
  if (times.length !== 6) throw new Error(`日時の選択欄は6つ必要（実際 ${times.length}）`)
  await times[0]!.setValue('14')
  await times[1]!.setValue('00')
  await fields.get('input[name="event.endsAt"]').setValue('2027-01-10')
  await times[2]!.setValue('16')
  await times[3]!.setValue('00')
  await fields.get('input[name="event.deadlineAt"]').setValue('2027-01-09')
  await times[4]!.setValue('23')
  await times[5]!.setValue('55')
}
