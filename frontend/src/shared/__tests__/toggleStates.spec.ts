import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createToggleStates } from '../toggleStates'

// 返事を好きなときに返せる約束
function later<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

const send = vi.fn<(id: number, on: boolean) => Promise<number>>()
const onError = vi.fn<(id: number, error: unknown) => void>()

const off = { on: false, count: 3 }

describe('toggleStates（押して切り替えるものの状態をそろえる係）', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    send.mockResolvedValue(4)
  })

  const create = () => createToggleStates({ send, onError })

  it('覚えていなければ、渡された値', () => {
    const states = create()

    expect(states.isOn(1, true)).toBe(true)
    expect(states.count(1, 5)).toBe(5)
  })

  it('押したら、返事を待たずに変わる。返事の数に合わせる', async () => {
    const reply = later<number>()
    send.mockReturnValue(reply.promise)
    const states = create()

    states.set(1, off, true)

    expect(states.isOn(1, false)).toBe(true)
    expect(states.count(1, 3)).toBe(4)
    expect(send).toHaveBeenCalledWith(1, true)

    reply.resolve(10)
    await flushPromises()
    expect(states.count(1, 3)).toBe(10)
  })

  it('数は 0 より小さくしない', () => {
    send.mockReturnValue(later<number>().promise)
    const states = create()

    states.set(1, { on: true, count: 0 }, false)

    expect(states.count(1, 0)).toBe(0)
  })

  it('送っている間に2回押すと、送り直さない', async () => {
    const reply = later<number>()
    send.mockReturnValue(reply.promise)
    const states = create()

    states.set(1, off, true)
    states.set(1, off, false)
    states.set(1, off, true)
    reply.resolve(4)
    await flushPromises()

    expect(send).toHaveBeenCalledTimes(1)
    expect(states.isOn(1, false)).toBe(true)
  })

  it('送っている間に3回押すと、もう1回だけ送る', async () => {
    const reply = later<number>()
    send.mockReturnValueOnce(reply.promise).mockResolvedValue(3)
    const states = create()

    states.set(1, off, true)
    states.set(1, off, false)
    states.set(1, off, true)
    states.set(1, off, false)
    expect(send).toHaveBeenCalledTimes(1)
    reply.resolve(4)
    await flushPromises()

    expect(send.mock.calls).toEqual([
      [1, true],
      [1, false],
    ])
    expect(states.isOn(1, true)).toBe(false)
    expect(states.count(1, 99)).toBe(3)
  })

  it('1つの番号を送っている間も、別の番号は送れる', () => {
    send.mockReturnValue(later<number>().promise)
    const states = create()

    states.set(1, off, true)
    states.set(2, off, true)

    expect(send).toHaveBeenCalledTimes(2)
  })

  it('失敗したら、確かめられた最後の状態に戻し、1回だけ知らせる。続けては送らない', async () => {
    const reply = later<number>()
    send.mockReturnValue(reply.promise)
    const states = create()
    states.set(1, off, true)
    states.set(1, off, false)
    states.set(1, off, true)

    const error = new Error('失敗')
    reply.reject(error)
    await flushPromises()

    expect(states.isOn(1, true)).toBe(false)
    expect(states.count(1, 99)).toBe(3)
    expect(onError.mock.calls).toEqual([[1, error]])
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('2回目の送信で失敗したら、1回目で確かめられた状態に戻す', async () => {
    const reply = later<number>()
    send.mockReturnValueOnce(reply.promise).mockRejectedValue(new Error('失敗'))
    const states = create()
    states.set(1, off, true)
    states.set(1, off, false)

    reply.resolve(4)
    await flushPromises()

    expect(states.isOn(1, false)).toBe(true)
    expect(states.count(1, 0)).toBe(4)
  })

  describe('読み直した値（mark と learn）', () => {
    it('新しく読んだ値で上書きする', async () => {
      const states = create()
      states.set(1, off, true)
      await flushPromises()

      states.learn([{ id: 1, on: false, count: 8 }], states.mark())

      expect(states.isOn(1, true)).toBe(false)
      expect(states.count(1, 0)).toBe(8)
    })

    it('数がないときは、覚えている数を残す', async () => {
      const states = create()
      states.set(1, off, true)
      await flushPromises()

      states.learn([{ id: 1, on: true, count: null }], states.mark())

      expect(states.count(1, 0)).toBe(4)
    })

    it('読み始めたあとに押された番号は、上書きしない', async () => {
      const states = create()
      const mark = states.mark()

      states.set(1, off, true)
      await flushPromises()
      states.learn([{ id: 1, on: false, count: 3 }], mark)

      expect(states.isOn(1, false)).toBe(true)
    })

    it('送っている最中の番号は、上書きしない', () => {
      send.mockReturnValue(later<number>().promise)
      const states = create()
      states.set(1, off, true)

      states.learn([{ id: 1, on: false, count: 3 }], states.mark())

      expect(states.isOn(1, false)).toBe(true)
    })

    it('返事と同じ頃に読んだ古い一覧で、戻らない', async () => {
      const reply = later<number>()
      send.mockReturnValue(reply.promise)
      const states = create()
      states.set(1, off, true)

      const mark = states.mark() // 送っている最中に読み始める
      reply.resolve(4)
      await flushPromises()
      states.learn([{ id: 1, on: false, count: 3 }], mark)

      expect(states.isOn(1, false)).toBe(true)
      expect(states.count(1, 0)).toBe(4)
    })
  })

  describe('空にする（clear）', () => {
    it('全部忘れて、遅れた返事は捨て、続きも送らない', async () => {
      const reply = later<number>()
      send.mockReturnValue(reply.promise)
      const states = create()
      states.set(1, off, true)
      states.set(1, off, false)

      states.clear()
      reply.resolve(4)
      await flushPromises()

      expect(states.isOn(1, false)).toBe(false)
      expect(states.count(1, 3)).toBe(3)
      expect(send).toHaveBeenCalledTimes(1)
    })

    it('遅れた失敗は、知らせない', async () => {
      const reply = later<number>()
      send.mockReturnValue(reply.promise)
      const states = create()
      states.set(1, off, true)

      states.clear()
      reply.reject(new Error('失敗'))
      await flushPromises()

      expect(onError).not.toHaveBeenCalled()
    })

    it('空にする前に読み始めた値は、使わない', () => {
      const states = create()
      const before = states.mark()

      states.clear()
      states.learn([{ id: 1, on: true, count: 1 }], before)

      expect(states.isOn(1, false)).toBe(false)
    })
  })
})
