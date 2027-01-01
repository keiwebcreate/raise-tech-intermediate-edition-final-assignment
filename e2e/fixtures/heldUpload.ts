import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

// 返事をしない送り先（S3 の代わり）。ブラウザが本当に送信をやめたかは、
// 返事の前に接続が切れたことで見る。どのブラウザでも同じ形で確かめられる
export async function startHeldUpload() {
  let onReceived = () => {}
  let onAborted = () => {}
  const received = new Promise<void>((resolve) => (onReceived = resolve))
  const aborted = new Promise<void>((resolve) => (onAborted = resolve))
  let isAborted = false
  let closing = false // 後片付けの切断は、中断に数えない

  const server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*')
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Methods': 'PUT',
        'Access-Control-Allow-Headers': request.headers['access-control-request-headers'] ?? '',
      })
      return response.end()
    }
    if (request.method !== 'PUT') {
      response.writeHead(405)
      return response.end()
    }
    request.resume() // 中身は読み捨てて、返事はしない
    response.on('close', () => {
      if (closing) return
      isAborted = true
      onAborted()
    })
    onReceived()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${port}/`,
    received,
    aborted,
    isAborted: () => isAborted,
    close: () =>
      new Promise<void>((resolve) => {
        closing = true
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
