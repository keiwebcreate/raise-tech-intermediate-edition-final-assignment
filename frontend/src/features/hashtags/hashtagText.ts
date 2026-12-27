import { trimContent } from '@/shared/text'

// ハッシュタグの決まり（hashtag.md 3章）。サーバーの HashtagText（backend/app/lib/hashtag_text.rb）と同じ。
// 片方を直したら、もう片方も直す（backend/spec/fixtures/hashtag_cases.json を両方のテストが読む）
export const HASHTAG_MAX_LENGTH = 30

const WORD = String.raw`\p{L}\p{M}\p{N}_＿`
// 絵文字の形を決める印。分類は「結合する記号」だが、この後ろの # は拾う（❤️ や 1️⃣ のすぐあと）
const EMOJI_MARKS = String.raw`\u{FE0E}\u{FE0F}\u{20E3}`
// URL は先に読み飛ばす。# は、使える文字のすぐあとなら拾わない
const PATTERN = new RegExp(
  String.raw`https?:\/\/[\x21-\x7E]+|(?:(?<![${WORD}])|(?<=[${EMOJI_MARKS}]))[#＃]([${WORD}]+)`,
  'gu',
)
// そろえた形で確かめる（NFKC で記号や空白に変わる文字があるため）。文字が1つは要る
const NAME = new RegExp(
  String.raw`^(?!\p{M})(?=.*\p{L})[\p{L}\p{M}\p{N}_]{1,${HASHTAG_MAX_LENGTH}}$`,
  'u',
)

// 1文字ずつ小文字にする（言葉ごとだと、最後の Σ がサーバーと違う形になる）
const normalizeOnce = (text: string) =>
  [...text.normalize('NFKC')].map((character) => character.toLowerCase()).join('')
// 2回通す：1回だと、そろえた形をもう一度そろえると変わる文字がある（J̌ など）
const normalize = (text: string) => normalizeOnce(normalizeOnce(text))

export type HashtagPart = { text: string; hashtag: string | null } // hashtag はそろえた名前

// 本文を、ただの文字とハッシュタグに分ける。text をつなげると、必ず元の本文に戻る
export function splitHashtags(text: string): HashtagPart[] {
  const parts: HashtagPart[] = []
  let end = 0
  for (const match of text.matchAll(PATTERN)) {
    const word = match[1]
    if (word === undefined) continue // URL は、ただの文字のまま
    const name = normalize(word)
    if (!NAME.test(name)) continue
    if (match.index > end) parts.push({ text: text.slice(end, match.index), hashtag: null })
    parts.push({ text: match[0], hashtag: name })
    end = match.index + match[0].length
  }
  if (end < text.length) parts.push({ text: text.slice(end), hashtag: null })
  return parts
}

// 本文のハッシュタグの名前（重なりなし）
export function hashtagNames(text: string): string[] {
  return [...new Set(splitHashtags(text).flatMap((part) => part.hashtag ?? []))]
}

// 検索の言葉・URL の言葉をそろえる（先頭の # と空白は、いくつあっても取る）
export function normalizeHashtagQuery(text: string): string {
  return trimContent(normalize(text).replace(/^[#\p{White_Space}]+/u, ''))
}
