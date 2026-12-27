import { reactive } from 'vue'

// 押して切り替えるもの（フォロー・いいね）の状態を、番号ごとに覚える。
// 同じ番号のボタンがいくつ出ていても、1か所で押せば全部そろう。
// 使うストアは、ログアウトや別の人のログインで clear() を呼ぶ

type Entry = {
  on: boolean // 画面に出している状態（最後に押したとおり）
  saved: boolean // サーバーに届いている状態
  count: number | null // サーバーで確かめた数（分からなければ null）
  sending: boolean
  changedAt: number // 押した・返事が来た順番。これより前に読み始めた値では上書きしない
}

export function createToggleStates({
  send,
  onError,
}: {
  send: (id: number, on: boolean) => Promise<number> // 返すのは、変えたあとの数
  onError: (id: number, error: unknown) => void
}) {
  const entries = reactive(new Map<number, Entry>())
  let clock = 0
  let session = 0 // 空にするたびに増やし、前の人の返事を捨てる
  let clearedAt = 0 // 最後に空にした順番。これより前に読み始めた値は、前の人のもの

  function isOn(id: number, fallback: boolean): boolean {
    return entries.get(id)?.on ?? fallback
  }

  // 押した直後は、返事を待たずに ＋1・−1 する
  function count(id: number, fallback: number): number {
    const entry = entries.get(id)
    if (!entry) return fallback
    return Math.max(0, (entry.count ?? fallback) + Number(entry.on) - Number(entry.saved))
  }

  // current は、まだ覚えていないときの今の状態
  function set(id: number, current: { on: boolean; count: number | null }, on: boolean) {
    if (!entries.has(id)) {
      entries.set(id, {
        on: current.on,
        saved: current.on,
        count: current.count,
        sending: false,
        changedAt: 0,
      })
    }
    const entry = entries.get(id)!
    entry.on = on
    entry.changedAt = ++clock
    if (!entry.sending) void flush(id, entry)
  }

  // 番号ごとに、送るのは1つずつ。返事のあとで押した状態と違っていたら、もう1回送る
  async function flush(id: number, entry: Entry) {
    const current = session
    entry.sending = true
    try {
      while (entry.on !== entry.saved) {
        const wanted = entry.on
        const result = await send(id, wanted)
        if (current !== session) return
        entry.saved = wanted
        entry.count = result
        entry.changedAt = ++clock
      }
    } catch (error) {
      if (current !== session) return
      entry.on = entry.saved
      entry.changedAt = ++clock
      onError(id, error)
    } finally {
      entry.sending = false
    }
  }

  // 画面が読み始める前に呼ぶ
  function mark(): number {
    return clock
  }

  // 画面が新しく読んだ値で上書きする。
  // 読み始めたあとに押された番号・送っている最中の番号は、古い値かもしれないので上書きしない
  function learn(values: { id: number; on: boolean; count: number | null }[], since: number) {
    if (since < clearedAt) return
    for (const value of values) {
      const entry = entries.get(value.id)
      if (entry && (entry.sending || entry.changedAt > since)) continue
      entries.set(value.id, {
        on: value.on,
        saved: value.on,
        count: value.count ?? entry?.count ?? null,
        sending: false,
        changedAt: entry?.changedAt ?? 0,
      })
    }
  }

  function clear() {
    session += 1
    clearedAt = ++clock
    entries.clear()
  }

  return { isOn, count, set, mark, learn, clear }
}
