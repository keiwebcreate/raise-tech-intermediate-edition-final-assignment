// 色カードの地の色。どれも白い文字と 4.5:1 以上（コントラストの決まり）
export const COVER_COLORS = [
  '#2B4C7E',
  '#7A3B4F',
  '#3D6B5C',
  '#6A5A3A',
  '#5B4A7A',
  '#8A4B2A',
  '#2F5D62',
  '#4A5568',
]

// 題名から色を決める（同じ本は、どの画面でも同じ色）
export function coverColor(title: string): string {
  let hash = 0
  for (const character of title) {
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0
  }
  return COVER_COLORS[hash % COVER_COLORS.length] ?? '#2B4C7E'
}
