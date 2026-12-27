import { useRouter } from 'vue-router'

// 「←」や、詳細で消したあと。前の画面がなければ（URL を直接開いたとき）、ホームへ
export function useGoBack() {
  const router = useRouter()

  return async function goBack() {
    if (router.options.history.state.back) router.back()
    else await router.push('/')
  }
}
