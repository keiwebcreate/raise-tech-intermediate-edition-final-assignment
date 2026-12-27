import { defineStore } from 'pinia'
import { ref } from 'vue'

import { toApiError } from '@/shared/api/errors'
import * as authApi from './authApi'

// ログインの状態。画面を開いたとき・凍った画面が戻ったときに、サーバーに確かめる
export const useAuthStore = defineStore('auth', () => {
  const status = ref<'checking' | 'ready' | 'failed'>('checking')
  const user = ref<authApi.Me | null>(null)
  const sessionExpired = ref(false) // ログイン画面に「期限が切れました」を出すか

  let checking: Promise<void> | null = null

  async function check() {
    status.value = 'checking'
    try {
      await authApi.fetchCsrfToken() // refresh の POST に要るので、先にもらう
      user.value = await authApi.fetchMe()
      status.value = 'ready'
    } catch (error) {
      user.value = null
      // 401 は「ログインしていない」。通信の失敗や 500 は、ログインしていないと決めつけない
      status.value = toApiError(error).status === 401 ? 'ready' : 'failed'
    }
  }

  function ensureChecked(): Promise<void> {
    checking ??= check()
    return checking
  }

  function recheck(): Promise<void> {
    user.value = null
    checking = check()
    return checking
  }

  function loggedInAs(me: authApi.Me) {
    user.value = me
    sessionExpired.value = false
  }

  async function login(input: authApi.LoginInput) {
    loggedInAs(await authApi.login(input))
  }

  async function signup(input: authApi.SignupInput) {
    loggedInAs(await authApi.signup(input))
  }

  async function logout() {
    await authApi.logout()
    user.value = null
    sessionExpired.value = false
  }

  // プロフィールを直したら、メニューの名前とアイコンもそろえる。
  // 返事を待つ間に別の人になっていたら、何もしない（id は変わらないので、投稿の書きかけなどは残る）
  function updateProfile(changed: Pick<authApi.Me, 'id' | 'displayName' | 'iconUrl'>) {
    if (user.value?.id !== changed.id) return
    const { displayName, iconUrl } = changed
    user.value = { ...user.value, displayName, iconUrl }
  }

  function expire() {
    user.value = null
    sessionExpired.value = true
  }

  return {
    status,
    user,
    sessionExpired,
    ensureChecked,
    recheck,
    login,
    signup,
    logout,
    updateProfile,
    expire,
  }
})
