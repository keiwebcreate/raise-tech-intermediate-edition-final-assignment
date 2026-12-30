// カードの余白を押したときだけ、行き先へ移る。
// リンク・ボタン・動画（再生などのボタン）の上と、文字を選んでいる間は移らない
export function isCardClick(event: MouseEvent): boolean {
  if ((event.target as HTMLElement).closest('a, button, video')) return false
  return !window.getSelection()?.toString()
}
