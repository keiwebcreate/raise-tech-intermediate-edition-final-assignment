import { computed, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

import { ignoreComposingEnter } from '@/shared/form/useForm'
import { countCharacters } from '@/shared/text'

const DELAY = 300 // 入力が止まってから探すまで（ミリ秒）

type Options = {
  query: () => string | null // URL の言葉。ほかの画面へ移る途中は null
  normalize: (text: string) => string // 欄の文字を、探す言葉にそろえる
  measure?: (text: string) => string // 空かどうかと長さを判定する言葉にそろえる
  maxLength: number // そろえた言葉の上限
  onSearch: (text: string) => void // URL を変える
  load: () => void // 今の URL の言葉で読む
  reset: () => void // 結果を片づける
}

// 打つたびに探す（user-search.md 4.1）。form の input・compositionend に onInput、submit に onSubmit、
// keydown.enter に onKeydown を付ける。
// words を watch しない（Vuetify の欄は、日本語の変換の途中でも v-model を変える）
export function useAutoSearch(options: Options) {
  const words = ref('')
  const effective = options.measure ?? options.normalize
  const isTooLong = (text: string) => countCharacters(text) > options.maxLength
  const tooLong = computed(() => isTooLong(effective(words.value)))

  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => clearTimeout(timer)

  function onInput(event: Event) {
    cancel()
    if ((event as InputEvent).isComposing) return // 変換を決めると compositionend が来る
    timer = setTimeout(() => {
      const check = effective(words.value)
      const next = check ? options.normalize(words.value) : ''
      if (!isTooLong(check) && next !== options.query()) options.onSearch(next)
    }, DELAY)
  }

  // Enter。URL と同じ言葉でも読み直す
  function onSubmit() {
    cancel()
    const check = effective(words.value)
    if (isTooLong(check)) return
    const next = check ? options.normalize(words.value) : ''
    if (next !== options.query()) options.onSearch(next)
    else if (check) options.load()
  }

  // 変換を決める Enter と、押しっぱなしの2回目からの Enter では送らない（1秒に何十回も読み直さないように）
  function onKeydown(event: KeyboardEvent) {
    ignoreComposingEnter(event)
    if (event.repeat) event.preventDefault()
  }

  watch(
    options.query,
    (query) => {
      if (query === null) return
      const check = effective(query)
      // いつも書き換えると、打った空白が消えて続きが打てない
      if (options.normalize(words.value) !== query) words.value = query
      if (!check || isTooLong(check)) options.reset()
      else options.load()
    },
    { immediate: true },
  )

  // 打った直後にほかの画面へ移っても、検索の画面に引き戻さない
  onBeforeRouteLeave(cancel)
  onUnmounted(cancel)

  return { words, tooLong, onInput, onSubmit, onKeydown }
}
