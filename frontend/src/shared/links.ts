// 今の画面で開くリンクが押されたか（モーダルを閉じるきっかけ）。今いる画面と同じ行き先だと URL が
// 変わらないので、画面が替わったことではなく、リンクが押されたことで見る。別のタブで開くときは含めない
export function isSameTabLinkClick(event: MouseEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.shiftKey) return false
  return (event.target as HTMLElement).closest('a') !== null
}
