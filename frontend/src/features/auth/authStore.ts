import { defineStore } from 'pinia'
import { ref } from 'vue'

import { ApiError, toApiError } from '@/shared/api/errors'
import * as authApi from './authApi'

// ログインの状態。画面を開いたとき・凍った画面が戻ったときに、サーバーに確かめる
export const useAuthStore = defineStore('auth', () => {
  const status = ref<'checking' | 'ready' | 'failed'>('checking')
  const user = ref<authApi.Me | null>(null)
  const sessionExpired = ref(false) // ログイン画面に「期限が切れました」を出すか
  const withdrawn = ref(false) // ログイン画面に「退会しました」を出すか

  let checking: Promise<void> | null = null
  let withdrawingId: number | null = null // 退会を送っている人の ID

  async function check() {
    status.value = 'checking'
    try {
      await authApi.fetchCsrfToken() // refresh の POST に要るので、先にもらう
      user.value = await authApi.fetchMe()
      withdrawn.value = false // ログイン中の人がいれば、前の退会の印は残さない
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
    withdrawingId = null // 前の退会の返事が捨てられて終わらなくても、次の期限切れを止めない
    user.value = null
    checking = check()
    return checking
  }

  function loggedInAs(me: authApi.Me) {
    user.value = me
    sessionExpired.value = false
    withdrawn.value = false
    withdrawingId = null // 前の退会の返事が捨てられて終わらなくても、次の期限切れを止めない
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
    withdrawn.value = false
  }

  // プロフィールを直したら、メニューの名前とアイコンもそろえる。
  // 返事を待つ間に別の人になっていたら、何もしない（id は変わらないので、投稿の書きかけなどは残る）
  function updateProfile(changed: Pick<authApi.Me, 'id' | 'displayName' | 'iconUrl'>) {
    if (user.value?.id !== changed.id) return
    const { displayName, iconUrl } = changed
    user.value = { ...user.value, displayName, iconUrl }
  }

  function expire() {
    // 退会を送っている間は効かせない（先に user が空になると、届いた 204 が捨てられる）
    if (withdrawingId !== null && withdrawingId === user.value?.id) return
    user.value = null
    sessionExpired.value = true
    withdrawn.value = false
  }

  async function withdraw(password: string) {
    if (!user.value) throw new ApiError(401, 'UNAUTHENTICATED', 'ログインしてください')
    withdrawingId = user.value.id
    try {
      await authApi.withdraw(password)
    } catch (error) {
      withdrawingId = null
      if (toApiError(error).status === 401) expire()
      throw error
    }
    withdrawingId = null
    // user が空になると画面が作り直されるので、ログイン画面に出す印を先に立てる
    withdrawn.value = true
    sessionExpired.value = false
    user.value = null
  }

  return {
    status,
    user,
    sessionExpired,
    withdrawn,
    ensureChecked,
    recheck,
    login,
    signup,
    logout,
    updateProfile,
    expire,
    withdraw,
  }
})
