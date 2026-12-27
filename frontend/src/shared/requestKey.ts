// 投稿・コメントの「送り直しの番号」（requestKey）。返事が途切れて、同じ内容のまま
// もう一度送っても、サーバーは同じ番号なら2件にしない（post.md 7.2・comment.md 7章）
export function createRequestKey() {
  let last: { input: string; key: string } | null = null

  return {
    // 前と同じ内容なら前の番号、違えば新しい番号
    keyFor(input: unknown): string {
      const text = JSON.stringify(input)
      if (last === null || last.input !== text) last = { input: text, key: randomKey() }
      return last.key
    },
    // 送れたら呼ぶ（次は、同じ内容でも別の投稿）
    clear() {
      last = null
    },
  }
}

// 16進32文字。crypto.randomUUID は、LAN の http で開いたスマホでは使えない
function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
