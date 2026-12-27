// 文字数を数える（画面・サーバー・DB で同じ数え方にする）
export function countCharacters(text: string): number {
  // `.length` だと絵文字が2と数えられるので、コードポイント単位に分けて数える
  return [...text].length
}

// 前後の空白と改行を取る。サーバーの User.trim（[[:space:]]）と同じ範囲にする
// （JavaScript の trim() は U+FEFF を取り、U+0085 を取らないので使わない）。
// 後ろは「直前が空白でない所」からだけ探す（長い空白の並びで時間がかからないように）
export function trimContent(text: string): string {
  return text
    .replace(/^\p{White_Space}+/u, '')
    .replace(/(?<!\p{White_Space})\p{White_Space}+$/u, '')
}
