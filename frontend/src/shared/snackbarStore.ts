import { defineStore } from 'pinia'
import { ref } from 'vue'

// 画面の下に少しの間だけ出る文言（screen-design.md 3.4）。表示は AppLayout がする
export const useSnackbarStore = defineStore('snackbar', () => {
  const message = ref('')
  const visible = ref(false)

  function show(text: string) {
    message.value = text
    visible.value = true
  }

  return { message, visible, show }
})
