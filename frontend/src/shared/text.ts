// 文字数を数える（画面・サーバー・DB で同じ数え方にする）
export function countCharacters(text: string): number {
  // `.length` だと絵文字が2と数えられるので、コードポイント単位に分けて数える
  return [...text].length
}
