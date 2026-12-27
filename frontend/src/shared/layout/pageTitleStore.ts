import { defineStore } from 'pinia'
import { ref } from 'vue'

// 画面が中身を読んでから決める見出し（例：プロフィールの名前）。
// どの URL の見出しかも持つので、次の画面には出ない
export const usePageTitleStore = defineStore('pageTitle', () => {
  const current = ref<{ path: string; title: string } | null>(null)

  function set(path: string, title: string) {
    current.value = { path, title }
  }

  return { current, set }
})
