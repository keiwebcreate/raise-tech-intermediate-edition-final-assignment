import { flushPromises } from '@vue/test-utils'
import { beforeEach, onTestFinished, expect, vi } from 'vitest'
import { useAuthStore } from '@/features/auth/authStore'
import * as commentsApi from '@/features/comments/commentsApi'
import * as groupsApi from '@/features/groups/groupsApi'
import { group } from '@/features/groups/__tests__/fixtures'
import * as postsApi from '@/features/posts/postsApi'
import { collectPostEvents } from '@/features/posts/__tests__/mountPosts'
import { body, mountScreen } from '@/shared/__tests__/mountScreen'
import { stubBrowserForVuetify } from '@/shared/__tests__/browserStubs'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { articlePost, articlePostDetail, imageFile } from './fixtures'
import { checkArticleRenderErrors } from './renderErrors'
import * as articlesApi from '../articlesApi'

export { body, click } from '@/shared/__tests__/mountScreen'
export {
  deferred,
  choosePlace,
  openGroup,
  approvalGroup,
  theConfirm,
  openConfirms,
} from '@/features/posts/__tests__/postPlaceHelpers'

export function prepareArticlePage() {
  checkArticleRenderErrors()
  beforeEach(() => {
    vi.resetAllMocks()
    stubBrowserForVuetify()
    vi.stubGlobal('innerWidth', 1280)
    vi.mocked(groupsApi.fetchPostableGroups).mockResolvedValue([])
    vi.mocked(groupsApi.fetchGroup).mockResolvedValue(group({ myStatus: 'member' }))
    vi.mocked(postsApi.fetchPost).mockResolvedValue(articlePostDetail())
    vi.mocked(commentsApi.fetchComments).mockResolvedValue({ items: [], nextCursor: null })
    vi.mocked(postsApi.uploadImage).mockResolvedValue({
      key: 'temporary/new.webp',
      url: 'https://s3.example/new.webp',
    })
    vi.mocked(articlesApi.createArticle).mockResolvedValue(articlePost({ id: 42 }))
    vi.mocked(articlesApi.updateArticle).mockResolvedValue(articlePost({ id: 1 }))
  })
}

export async function openEditor(path = '/articles/new', ready = true) {
  const collected = collectPostEvents()
  onTestFinished(() => collected.scope.stop())
  const mounted = await mountScreen(path)
  if (ready) await vi.waitFor(() => expect(body().find('input[name="title"]').exists()).toBe(true))
  return {
    ...mounted,
    events: collected.events,
    auth: useAuthStore(mounted.pinia),
    snackbar: useSnackbarStore(mounted.pinia),
  }
}

export async function writeArticle(title = '題名', text = '本文') {
  await body().get('input[name="title"]').setValue(title)
  await body().get('textarea[name="blocks.0"]').setValue(text)
  await flushPromises()
}

export const blocks = () => body().findAll('[data-test="block-editor"]')

export function buttonNamed(name: string) {
  const button = body()
    .findAll('button')
    .find(
      (item) =>
        item.text().replace(/\s+/g, ' ').trim() === name || item.attributes('aria-label') === name,
    )
  if (!button) throw new Error(`ボタンが見つかりません: ${name}`)
  return button
}

export async function selectImage(file: File | null = imageFile()) {
  const input = body().get<HTMLInputElement>('input[type="file"][aria-label="画像を選ぶ"]')
  Object.defineProperty(input.element, 'files', { configurable: true, value: file ? [file] : [] })
  await input.trigger('change')
  await flushPromises()
}

export function submitButton() {
  return body().get<HTMLButtonElement>('[data-test="submit-article"]')
}

export function textOfFirstBlock() {
  return body().get<HTMLTextAreaElement>('textarea[name="blocks.0"]').element.value
}
