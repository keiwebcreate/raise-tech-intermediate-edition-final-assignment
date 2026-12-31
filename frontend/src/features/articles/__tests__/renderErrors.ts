import { config } from '@vue/test-utils'
import { afterEach, beforeEach, expect, onTestFinished } from 'vitest'

// 未実装の描画例外も赤として記録する。Vueから例外を投げ直すと、未完の描画が
// 後続の既存テストに漏れるため、各テストの最後にまとめて確かめる。
export function checkArticleRenderErrors() {
  let errors: unknown[] = []
  let previous: typeof config.global.mixins
  beforeEach(() => {
    errors = []
    const currentErrors = errors
    onTestFinished(() => {
      expect(currentErrors, '記事の描画で例外が発生しない').toEqual([])
    })
    previous = config.global.mixins
    config.global.mixins = [
      ...previous,
      {
        errorCaptured(error) {
          errors.push(error)
          return false
        },
      },
    ]
  })
  afterEach(() => {
    config.global.mixins = previous
  })
}
