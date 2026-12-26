import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/shared/api/client'

// 本当には送らず、送ろうとした URL とヘッダーだけを覚える、XMLHttpRequest の代わり
const sent = { url: '', headers: {} as Record<string, string> }

class FakeXhr {
  status = 204
  readyState = 4
  statusText = ''
  responseText = ''
  responseURL = ''
  onloadend: (() => void) | null = null
  open(_method: string, url: string) {
    sent.url = url
  }
  setRequestHeader(name: string, value: string) {
    sent.headers[name.toLowerCase()] = value
  }
  getAllResponseHeaders() {
    return ''
  }
  send() {
    queueMicrotask(() => this.onloadend?.())
  }
}

describe('api', () => {
  beforeEach(() => {
    sent.url = ''
    sent.headers = {}
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    document.cookie = 'XSRF-TOKEN=token-1'
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('Cookie の CSRF トークンを X-CSRF-Token で送る', async () => {
    await api.post('/posts', { body: 'a' })
    expect(sent.url).toBe('/api/posts')
    expect(sent.headers['x-csrf-token']).toBe('token-1')
  })
})
