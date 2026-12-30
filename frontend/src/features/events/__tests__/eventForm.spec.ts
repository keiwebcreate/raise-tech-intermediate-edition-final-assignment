import { describe, expect, it } from 'vitest'
import {
  emptyEventFields,
  followStart,
  toEventInput,
  validateEvent,
  fromEvent,
  changedInput,
  fromCopy,
} from '../eventForm'
import { eventDetail } from './fixtures'
import { dt, fields, NOW } from './formFixtures'
import { copyFields, copySource } from './copyFixtures'

describe('イベント入力の変換と検証', () => {
  describe('複製（EV-10）', () => {
    it.each(['venue', 'online'] as const)('%s を写し、日時だけ必須の誤りにする', (locationType) => {
      const source = copySource({
        locationType,
        venue: locationType === 'venue' ? '渋谷のカフェ' : null,
        onlineUrl: locationType === 'online' ? 'https://meet.example/copy' : null,
      })
      const original = structuredClone(source)
      const result = fromCopy(source)
      expect(result).toEqual(
        copyFields({
          locationType,
          venue: source.venue ?? '',
          onlineUrl: source.onlineUrl ?? '',
        }),
      )
      expect(validateEvent(result, NOW)).toEqual({
        'event.startsAt': '開始日時を入力してください',
        'event.endsAt': '終了日時を入力してください',
        'event.deadlineAt': '締め切りを入力してください',
      })
      expect(source).toEqual(original)
      result.starts.date = '2027-01-10'
      expect(result.ends.date).toBe('')
      expect(result.deadline.date).toBe('')
    })
  })
  describe('イベントの編集（#92）', () => {
    it.each([
      ['2027-01-10T05:00:00Z', dt()],
      ['2027-01-09T15:05:00Z', dt('2027-01-10', '00', '05')],
    ] as const)('fromEvent は %s を日本時間の欄にする', (startsAt, starts) => {
      expect(fromEvent(eventDetail({ startsAt, onlineUrl: 'https://meet.example/a' }))).toEqual({
        ...fields({ locationType: 'online', venue: '', onlineUrl: 'https://meet.example/a' }),
        starts,
      })
    })

    it('fromEvent は null の会場とない URL を空文字、定員を文字にする', () => {
      const source = eventDetail({ venue: null, capacity: 100 })
      const original = structuredClone(source)
      expect(fromEvent(source)).toMatchObject({ venue: '', onlineUrl: '', capacity: '100' })
      expect(source).toEqual(original)
    })

    it.each([
      ['変更なし', {}, {}],
      ['正規化だけ', { title: '　1月の読書会 ', capacity: '６', venue: ' 渋谷のカフェ\n' }, {}],
      [
        '開始の分',
        { starts: dt('2027-01-10', '14', '30') },
        { startsAt: '2027-01-10T14:30:00+09:00' },
      ],
      ['会場だけ', { venue: '新しい会場' }, { venue: '新しい会場' }],
    ] as const)('changedInput：%s', (_name, values, expected) => {
      expect(changedInput(fields(), fields(values))).toEqual(expected)
    })

    it('オンラインから会場へ替えたら新しい場所だけ返し、URL はキーごと落とす', () => {
      const before = fields({
        locationType: 'online',
        venue: '',
        onlineUrl: 'https://meet.example/a',
      })
      const result = changedInput(before, {
        ...before,
        locationType: 'venue',
        venue: '渋谷のカフェ',
      })
      expect(result).toEqual({ locationType: 'venue', venue: '渋谷のカフェ' })
      expect(result).not.toHaveProperty('onlineUrl')
    })

    it('オンラインから会場へ往復して URL が同じなら変更なし', () => {
      const before = fields({
        locationType: 'online',
        onlineUrl: 'https://meet.example/a',
        venue: '',
      })
      expect(changedInput(before, { ...before, venue: '途中で入れた会場' })).toEqual({})
    })

    it('過ぎた締め切りを変えず会場だけ直せる', () => {
      const before = fields({ deadline: dt('2026-12-26') })
      expect(validateEvent({ ...before, venue: '新しい会場' }, NOW, before)).toEqual({})
    })

    it('過ぎた開始と1年より先の開始も、変えていなければ時間の範囲を確かめない', () => {
      for (const date of ['2026-12-26', '2028-01-10']) {
        const before = fields({ starts: dt(date), ends: dt(date, '16'), deadline: dt(date) })
        expect(validateEvent(before, NOW, before)).toEqual({})
      }
    })

    it('締め切りを別の過去に変えたら断る', () => {
      const before = fields({ deadline: dt('2026-12-25') })
      expect(validateEvent({ ...before, deadline: dt('2026-12-26') }, NOW, before)).toHaveProperty(
        ['event.deadlineAt'],
        '締め切りは今より後で、開始日時までにしてください',
      )
    })

    it('過ぎた締め切りを今より後へ延ばせる', () => {
      const before = fields({ deadline: dt('2026-12-26') })
      expect(validateEvent(fields(), NOW, before)).toEqual({})
    })

    it('開始を締め切りより前へ動かすと締め切りの誤り', () => {
      const before = fields()
      expect(
        validateEvent({ ...before, starts: dt('2027-01-09', '14') }, NOW, before),
      ).toHaveProperty(['event.deadlineAt'], '締め切りは今より後で、開始日時までにしてください')
    })

    it.each([
      [{ starts: dt('', '', '') }, 'event.startsAt'],
      [{ ends: dt() }, 'event.endsAt'],
      [{ ends: dt('2027-01-18') }, 'event.endsAt'],
      [{ deadline: dt('', '', '') }, 'event.deadlineAt'],
      [{ title: '' }, 'event.title'],
      [{ title: 'あ'.repeat(51) }, 'event.title'],
      [{ venue: '' }, 'event.venue'],
      [{ capacity: '1' }, 'event.capacity'],
    ] as const)('編集でも必須・項目間の比較を確かめる %j', (values, key) => {
      const before = fields(values)
      expect(validateEvent(before, NOW, before)).toHaveProperty([key])
    })

    it('before がなければ過ぎた開始と締め切りを従来どおり断る', () => {
      const value = fields({ starts: dt('2026-12-26'), deadline: dt('2026-12-26') })
      expect(validateEvent(value, NOW)).toMatchObject({
        'event.startsAt': '開始日時は今より後にしてください',
        'event.deadlineAt': '締め切りは今より後で、開始日時までにしてください',
      })
    })
  })
  it('初期値は会場で、ほかは空', () => {
    expect(emptyEventFields()).toEqual({
      title: '',
      starts: dt('', '', ''),
      ends: dt('', '', ''),
      locationType: 'venue',
      venue: '',
      onlineUrl: '',
      capacity: '',
      deadline: dt('', '', ''),
    })
  })

  it('未操作なら終了の日付だけと締め切りの日時が開始についていく', () => {
    const first = followStart(fields({ ends: dt('', '16', '30') }), {
      endDate: false,
      deadline: false,
    })
    expect(first.ends).toEqual(dt('2027-01-10', '16', '30'))
    expect(first.deadline).toEqual(dt())
    const changed = followStart(
      { ...first, starts: dt('2027-02-02', '09', '05') },
      { endDate: false, deadline: false },
    )
    expect(changed.ends).toEqual(dt('2027-02-02', '16', '30'))
    expect(changed.deadline).toEqual(dt('2027-02-02', '09', '05'))
  })

  it.each([true, false])('終了を触ったら保持し、締め切りの操作済み=%s を守る', (deadline) => {
    const source = fields({
      starts: dt('2027-02-02'),
      ends: dt('2027-02-03', '16'),
      deadline: dt('', '', ''),
    })
    const result = followStart(source, { endDate: true, deadline })
    expect(result.ends).toEqual(source.ends)
    expect(result.deadline).toEqual(deadline ? dt('', '', '') : source.starts)
  })

  it('未操作の終了は時分を空のままにする', () => {
    expect(
      followStart(fields({ ends: dt('', '', '') }), { endDate: false, deadline: false }).ends,
    ).toEqual(dt('2027-01-10', '', ''))
  })

  it.each([
    { title: '', key: 'event.title', message: '題名を入力してください' },
    { title: '📚'.repeat(51), key: 'event.title', message: '題名は50文字以内で入力してください' },
    { starts: dt('', '14', '00'), key: 'event.startsAt', message: '開始日時を入力してください' },
    {
      starts: dt('2027-01-10', '', '00'),
      key: 'event.startsAt',
      message: '開始日時を入力してください',
    },
    {
      starts: dt('2027-01-10', '14', ''),
      key: 'event.startsAt',
      message: '開始日時を入力してください',
    },
    { starts: dt('読めない'), key: 'event.startsAt', message: '開始日時を入力してください' },
    {
      starts: dt('2026-12-27', '14'),
      key: 'event.startsAt',
      message: '開始日時は今より後にしてください',
    },
    {
      starts: dt('2026-12-27', '13', '55'),
      key: 'event.startsAt',
      message: '開始日時は今より後にしてください',
    },
    {
      starts: dt('2027-12-27', '14', '05'),
      key: 'event.startsAt',
      message: '開始日時は1年以内にしてください',
    },
    { ends: dt('', '', ''), key: 'event.endsAt', message: '終了日時を入力してください' },
    { ends: dt(), key: 'event.endsAt', message: '終了日時は開始日時より後にしてください' },
    {
      ends: dt('2027-01-17', '14', '05'),
      key: 'event.endsAt',
      message: '終了日時は開始から7日以内にしてください',
    },
    { venue: '　\n', key: 'event.venue', message: '会場を入力してください' },
    { venue: '📚'.repeat(101), key: 'event.venue', message: '会場は100文字以内で入力してください' },
    {
      locationType: 'online',
      onlineUrl: '',
      key: 'event.onlineUrl',
      message: 'https:// で始まる URL を入力してください',
    },
    {
      locationType: 'online',
      onlineUrl: 'https://a.example/' + 'a'.repeat(483),
      key: 'event.onlineUrl',
      message: 'URL は500文字以内で入力してください',
    },
    { deadline: dt('', '', ''), key: 'event.deadlineAt', message: '締め切りを入力してください' },
    {
      deadline: dt('2026-12-27', '14'),
      key: 'event.deadlineAt',
      message: '締め切りは今より後で、開始日時までにしてください',
    },
    {
      deadline: dt('2027-01-10', '14', '05'),
      key: 'event.deadlineAt',
      message: '締め切りは今より後で、開始日時までにしてください',
    },
  ] as const)(
    '$key の誤り $message（$title $starts $ends $venue $onlineUrl $deadline）',
    ({ key, message, ...values }) => {
      expect(validateEvent(fields(values), NOW)[key]).toBe(message)
    },
  )

  it.each([
    {
      starts: dt('2026-12-27', '14', '05'),
      ends: dt('2026-12-27', '14', '10'),
      deadline: dt('2026-12-27', '14', '05'),
    },
    { starts: dt('2027-12-27'), ends: dt('2027-12-27', '14', '05'), deadline: dt('2027-12-27') },
    { ends: dt('2027-01-10', '14', '05') },
    { ends: dt('2027-01-17') },
    { deadline: dt() },
    { deadline: dt('2026-12-27', '14', '05') },
    { title: '　' + '📚'.repeat(50) + '\n', venue: '　' + '📚'.repeat(100) + ' ' },
    { locationType: 'online', onlineUrl: 'https://a.example/' + 'a'.repeat(482), venue: '' },
    { locationType: 'online', onlineUrl: 'https://a.example/x?y=1#z', venue: '' },
  ] as const)('境目で通る %j', (values) => {
    expect(validateEvent(fields(values), NOW)).toEqual({})
  })

  it.each(['2', '100', '６', ' ６ '])('定員 %s を整数にする', (capacity) => {
    const form = fields({ capacity })
    expect(validateEvent(form, NOW)).toEqual({})
    expect(toEventInput(form).capacity).toBe(Number(capacity.normalize('NFKC').trim()))
  })
  it.each(['1', '101', '', '6.5', '-3', '1e1', '6人'])('定員 %s を断る', (capacity) => {
    expect(validateEvent(fields({ capacity }), NOW)['event.capacity']).toBe(
      '定員は2〜100人で入力してください',
    )
  })
  it.each([
    'http://a.example',
    'javascript:alert(1)',
    'https://',
    'https:///x',
    'https://a.example/a b',
    'https://a.example/a\u0085b',
    'https://a.example/a\u0000b',
  ])('URL %s を断る', (onlineUrl) => {
    expect(
      validateEvent(fields({ locationType: 'online', onlineUrl }), NOW)['event.onlineUrl'],
    ).toBe('https:// で始まる URL を入力してください')
  })

  it('複数の誤りは欄の順で返し、各欄は最初の1つだけ', () => {
    expect(validateEvent(emptyEventFields(), NOW)).toEqual({
      'event.title': '題名を入力してください',
      'event.startsAt': '開始日時を入力してください',
      'event.endsAt': '終了日時を入力してください',
      'event.venue': '会場を入力してください',
      'event.capacity': '定員は2〜100人で入力してください',
      'event.deadlineAt': '締め切りを入力してください',
    })
    expect(Object.keys(validateEvent(emptyEventFields(), NOW))).toEqual([
      'event.title',
      'event.startsAt',
      'event.endsAt',
      'event.venue',
      'event.capacity',
      'event.deadlineAt',
    ])
  })

  it('開始が読めなくても終了と締め切りの比較による誤りを作らない', () => {
    const errors = validateEvent(fields({ starts: dt('', '', '') }), NOW)
    expect(errors).toEqual({ 'event.startsAt': '開始日時を入力してください' })
  })

  it('会場は trimContent で整え、日本時間を明示して送る。URL のキーを入れない', () => {
    expect(
      toEventInput(
        fields({
          title: '\u0085読書会\u0085',
          venue: '　カフェ\n',
          onlineUrl: 'https://unused.example',
        }),
      ),
    ).toEqual({
      title: '読書会',
      startsAt: '2027-01-10T14:00:00+09:00',
      endsAt: '2027-01-10T16:00:00+09:00',
      deadlineAt: '2027-01-09T23:55:00+09:00',
      capacity: 6,
      locationType: 'venue',
      venue: 'カフェ',
    })
  })
  it('オンラインは URL を整え、会場のキーを入れない', () => {
    const result = toEventInput(
      fields({
        locationType: 'online',
        onlineUrl: '\u0085https://a.example/x?y=1#z\u0085',
        venue: '送らない会場',
      }),
    )
    expect(result).toEqual({
      title: '1月の読書会',
      startsAt: '2027-01-10T14:00:00+09:00',
      endsAt: '2027-01-10T16:00:00+09:00',
      deadlineAt: '2027-01-09T23:55:00+09:00',
      capacity: 6,
      locationType: 'online',
      onlineUrl: 'https://a.example/x?y=1#z',
    })
  })
})
