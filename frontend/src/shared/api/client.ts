import axios from 'axios'

// API を呼ぶ共通の道具。画面からの呼び出しは、必ずこれを通す
export const api = axios.create({
  baseURL: '/api', // 画面と API は同じオリジン。URL の頭に /api を付ける
  xsrfCookieName: 'XSRF-TOKEN', // サーバーが渡す CSRF トークンの Cookie の名前
  xsrfHeaderName: 'X-CSRF-Token', // Cookie の値を、このヘッダーに入れて送る（Rails が確かめる）
})
