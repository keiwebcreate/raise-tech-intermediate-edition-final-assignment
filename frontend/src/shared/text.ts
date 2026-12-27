// 文字数を数える（画面・サーバー・DB で同じ数え方にする）
export function countCharacters(text: string): number {
  // `.length` だと絵文字が2と数えられるので、コードポイント単位に分けて数える
  return [...text].length
}

// 見える文字があるか。サーバーの VisibleText（app/lib/visible_text.rb）と同じ決まり。
// 見えない文字は、空白・無視される文字（U+200B やハングルの詰め物 U+3164 など）・点字の空白（U+2800）
export function hasVisibleCharacter(text: string): boolean {
  return /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text)
}

// 表示名とグループ名に使えない文字（改行や NUL などの目に見えない文字）
export const NAME_FORBIDDEN_CHARACTERS = /[\p{Cc}\u2028\u2029]/u

// 前後の空白と改行を取る。サーバーの User.trim（[[:space:]]）と同じ範囲にする
// （JavaScript の trim() は U+FEFF を取り、U+0085 を取らないので使わない）。
// 後ろは「直前が空白でない所」からだけ探す（長い空白の並びで時間がかからないように）
export function trimContent(text: string): string {
  return text
    .replace(/^\p{White_Space}+/u, '')
    .replace(/(?<!\p{White_Space})\p{White_Space}+$/u, '')
}
