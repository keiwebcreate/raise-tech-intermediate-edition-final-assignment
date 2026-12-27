import { shallowRef } from 'vue'

// 読めなかった画像の URL（期限の1時間が切れたなど）。読み直して URL が変われば、また試す
export function useBrokenImages() {
  const broken = shallowRef(new Set<string>())

  function markBroken(url: string) {
    broken.value = new Set(broken.value).add(url)
  }

  return { isBroken: (url: string) => broken.value.has(url), markBroken }
}
