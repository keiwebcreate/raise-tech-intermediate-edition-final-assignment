import type { EventFormFields } from '../eventForm'

export const NOW = new Date('2026-12-27T05:00:00Z')
export const dt = (date = '2027-01-10', hour = '14', minute = '00') => ({ date, hour, minute })
export function fields(values: Partial<EventFormFields> = {}): EventFormFields {
  return {
    title: '1月の読書会',
    starts: dt(),
    ends: dt('2027-01-10', '16'),
    locationType: 'venue',
    venue: '渋谷のカフェ',
    onlineUrl: '',
    capacity: '6',
    deadline: dt('2027-01-09', '23', '55'),
    ...values,
  }
}
