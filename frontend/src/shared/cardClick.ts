// カードの余白を押したときだけ、行き先へ移る。
// リンク・ボタンの上と、文字を選んでいる間は移らない
export function isCardClick(event: MouseEvent): boolean {
  if ((event.target as HTMLElement).closest('a, button')) return false
  return !window.getSelection()?.toString()
}
