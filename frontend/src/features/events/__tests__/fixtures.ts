import type { EventDetail, EventSummary, EventInput } from '../eventsApi'

export function eventSummary(values: Partial<EventSummary> = {}): EventSummary {
  return {
    title: '1月の読書会',
    startsAt: '2027-01-10T05:00:00Z',
    endsAt: '2027-01-10T07:00:00Z',
    deadlineAt: '2027-01-09T14:55:00Z',
    locationType: 'online',
    venue: null,
    capacity: 6,
    participantCount: 3,
    waitingCount: 0,
    status: 'open',
    myRole: null,
    myWaitingNumber: null,
    ...values,
  }
}

export function eventDetail(values: Partial<EventDetail> = {}): EventDetail {
  return { ...eventSummary(), participantsPreview: [], ...values }
}

export function eventInput(): EventInput {
  return {
    title: '1月の読書会',
    startsAt: '2027-01-10T14:00:00+09:00',
    endsAt: '2027-01-10T16:00:00+09:00',
    deadlineAt: '2027-01-09T23:55:00+09:00',
    locationType: 'online',
    onlineUrl: 'https://meet.example/reading',
    capacity: 6,
  }
}
