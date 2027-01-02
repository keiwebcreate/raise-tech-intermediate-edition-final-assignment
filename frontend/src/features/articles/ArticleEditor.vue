<script setup lang="ts">
import {
  mdiBookPlusOutline,
  mdiClose,
  mdiDotsHorizontal,
  mdiImagePlusOutline,
  mdiPlus,
} from '@mdi/js'
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import BookCover from '@/features/books/BookCover.vue'
import BookPickerDialog from '@/features/books/BookPickerDialog.vue'
import type { AttachedBook } from '@/features/books/booksApi'
import { emitGroupRefused } from '@/features/groups/groupEvents'
import type { GroupOption } from '@/features/groups/groupsApi'
import type { DroppedPlace } from '@/features/posts/placeHint'
import PlaceName from '@/features/posts/PlaceName.vue'
import { emitPostEvent } from '@/features/posts/postEvents'
import { IMAGE_TYPES } from '@/features/posts/postLimits'
import PostPlaceField from '@/features/posts/PostPlaceField.vue'
import type { PostDetail } from '@/features/posts/postsApi'
import { useBrokenImages } from '@/features/posts/useBrokenImages'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { formatSavedAt } from '@/shared/date'
import { useForm } from '@/shared/form/useForm'
import { useGoBack } from '@/shared/layout/useGoBack'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { createRequestKey } from '@/shared/requestKey'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { countCharacters, trimContent } from '@/shared/text'
import { useLeaveGuard } from '@/shared/useLeaveGuard'
import { useUnloadGuard } from '@/shared/useUnloadGuard'
import ArticleAddButtons from './ArticleAddButtons.vue'
import ArticleBlockEditor from './ArticleBlockEditor.vue'
import { createArticleDraft, updateArticleDraft } from './articleDraftsApi'
import ArticleEditorBar from './ArticleEditorBar.vue'
import {
  applySavedImages,
  BLOCK_LABELS,
  BODY_MAX,
  countBody,
  emptyDraft,
  newBlock,
  snapshot,
  TITLE_MAX,
  toBlockInputs,
  toPreview,
  validateArticle,
  type ArticleDraft,
  type BlockType,
} from './articleForm'
import { ARTICLE_DRAFTS_PATH, editDraftPath } from './articleLinks'
import ArticlePreview from './ArticlePreview.vue'
import { createArticle, updateArticle, type ArticleInput } from './articlesApi'
import { clearImageSlot, fillImageSlot, type ImageSlot } from './imageSlot'
import { useArticleBlocks } from './useArticleBlocks'

// 記事を書く画面の本体（S-17）。新規と編集で共用。target は作るときだけ読む
// （別の記事や別の出す場所にするときは、呼ぶ側が :key で作り直す）
const props = defineProps<{
  target:
    | {
        mode: 'create'
        place: GroupOption | null
        dropped?: DroppedPlace
        // あれば、下書きの続き
        saved?: { id: number; draft: ArticleDraft; book: AttachedBook | null; updatedAt: string }
      }
    | { mode: 'edit'; post: PostDetail; draft: ArticleDraft }
}>()
// 下書きを新しく作った。URL を変える前に知らせる（呼ぶ側が、画面を作り直さないように）
const emit = defineEmits<{ drafted: [id: number] }>()
const target = props.target
const editing = target.mode === 'edit'
const resumed = target.mode === 'create' ? target.saved : undefined

const auth = useAuthStore()
const router = useRouter()
const snackbar = useSnackbarStore()
const goBack = useGoBack()
const { isMobile } = useScreenWidth()
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: SAVE_FAILED_MESSAGE,
})

const draft = target.mode === 'edit' ? target.draft : (resumed?.draft ?? emptyDraft())
const title = ref(draft.title)
const header = draft.header
const { blocks, removed, full, imagesFull, add, move, remove, restore } = useArticleBlocks(
  draft.blocks,
)
const book = shallowRef<AttachedBook | null>(
  target.mode === 'edit' ? target.post.book : (resumed?.book ?? null),
)
const bookId = () => book.value?.id ?? null
// 新規の出す場所（null は自分のタイムライン）。編集では変えられない
const place = shallowRef<GroupOption | null>(target.mode === 'create' ? target.place : null)
const placeField = useTemplateRef<InstanceType<typeof PostPlaceField>>('placeField')

const currentDraft = (): ArticleDraft => ({ title: title.value, header, blocks: blocks.value })
// 開いたとき・下書きを保存したときの内容。打つとブロックの中身は書き換わるので、ここで文字列にして持つ
let opened = snapshot(draft, bookId())
const changed = () => snapshot(currentDraft(), bookId()) !== opened

// ---- 下書きとのつながり ----

const draftId = ref<number | null>(resumed?.id ?? null) // null なら、次の保存で新しく作る
const savedAt = ref<string | null>(resumed?.updatedAt ?? null)
// サーバーの下書きに入っている出す場所
let savedPlaceId = target.mode === 'create' && resumed ? (target.place?.id ?? null) : null
let lost = false // 下書きが消えていて、今の文がどこにも保存されていない

// 出す場所が、使えなくなって自分のタイムラインに戻っている
const dropped = () => placeField.value?.droppedFrom !== undefined
// 保存ずみの下書きだけ、出す場所を選び直したことも「変えた」にする。自動で外れただけでは数えない
const placeChanged = () =>
  draftId.value !== null && !dropped() && (place.value?.id ?? null) !== savedPlaceId

const root = useTemplateRef<HTMLElement>('root')

async function focusOn(selector: string, options?: FocusOptions) {
  await nextTick()
  const element = root.value?.querySelector<HTMLElement>(selector)
  element?.focus(options)
  return element
}

const blockSelector = (id: number) => `[data-block-id="${id}"]`
const fieldSelector = (id: number) => `${blockSelector(id)} input, ${blockSelector(id)} textarea`
// 帯のボタンはいつも見えている。移るときに画面を動かすと（下の scroll-padding を避けようとする）、
// 書いていた所が見えなくなる
const focusBar = (name: string) => focusOn(`[data-test="${name}"]`, { preventScroll: true })
const focusSubmit = () => focusBar('submit-article')
// どちらのボタンから送ったか。回る印と、失敗したときの戻り先に使う
const action = ref<'draft' | 'publish'>('publish')
const focusPressed = () => (action.value === 'draft' ? focusBar('save-draft') : focusSubmit())

// ---- 誤り ----

// 誤りの blocks.{番号} は、送った並びの番号。送る直前の ID の並びを覚えて、ブロックに結び付ける
const sentIds = shallowRef<number[]>([])
const errorKey = (id: number) => `blocks.${sentIds.value.indexOf(id)}`
const blockError = (id: number) => errors.value[errorKey(id)]

// はじめの誤りの所へ。画像とブロック全体の誤りは、欄の名前では移れないのでここで移る
async function focusError() {
  const first = Object.keys(errors.value)[0]
  if (!first) return
  if (first === 'title') await focusOn('input[name="title"]')
  else if (first === 'headerImageKey') await focusOn('[data-test="pick-header-image"]')
  else if (first === 'blocks') {
    await nextTick()
    root.value?.querySelector('[data-test="blocks-error"]')?.scrollIntoView?.({ block: 'center' })
  } else {
    const id = sentIds.value[Number(first.split('.')[1])]
    const block = blocks.value.find((item) => item.id === id)
    if (!block) return
    if (block.type !== 'image') await focusOn(fieldSelector(block.id))
    else await focusOn(`${blockSelector(block.id)} [data-test="pick-block-image"]`)
  }
}

// 画面で分かる誤り。あればプレビューを閉じて出し、false を返す
function check(options?: { draft?: boolean }): boolean {
  sentIds.value = blocks.value.map((block) => block.id)
  errors.value = validateArticle(title.value, blocks.value, options)
  message.value = ''
  if (Object.keys(errors.value).length === 0) return true
  previewing.value = false
  void focusError()
  return false
}

// ---- ブロックの操作 ----

const activeId = shallowRef<number | null>(null) // スマホで ↑ ↓ × を出すブロック
const openAt = shallowRef<number | null>(null) // 「＋」を開いているのは、どのブロックの前か

async function addBlock(type: BlockType, index: number) {
  openAt.value = null
  // 画像は、選んでから足す（選ばずに閉じたら、何も足さない）
  if (type === 'image') return openPicker({ kind: 'new', index })
  const block = newBlock(type)
  add(block, index)
  activeId.value = block.id
  await focusOn(fieldSelector(block.id))
}

function updateBlock(index: number, text: string) {
  const block = blocks.value[index]
  if (!block) return
  if (block.type === 'image') block.caption = text
  else block.text = text
}

async function moveBlock(id: number, step: -1 | 1) {
  openAt.value = null
  move(id, step)
  await nextTick()
  const button = (name: string) =>
    root.value?.querySelector<HTMLButtonElement>(`${blockSelector(id)} [data-test="${name}"]`)
  const [pressed, other] = step === -1 ? ['move-up', 'move-down'] : ['move-down', 'move-up']
  const same = button(pressed!)
  // 端に着いて押せなくなったら、もう片方へ
  ;(same?.disabled ? button(other!) : same)?.focus()
}

async function removeBlock(id: number) {
  delete errors.value[errorKey(id)]
  openAt.value = null
  remove(id)
  await focusOn('[data-test="restore-block"]')
}

async function restoreBlock() {
  const id = removed.value?.block.id
  if (id === undefined) return
  openAt.value = null
  restore()
  activeId.value = id
  await focusOn(fieldSelector(id))
}

// ---- 画像 ----

// 送っている数。消したブロックや外した画像の送信も数える（同時に送るのは1枚）
const sending = ref(0)
const pickDisabled = computed(() => sending.value > 0 || submitting.value)
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
type PickTarget =
  { kind: 'header' } | { kind: 'new'; index: number } | { kind: 'block'; id: number }
let picking: PickTarget | null = null
const { isBroken, markBroken } = useBrokenImages()

function openPicker(where: PickTarget) {
  picking = where
  fileInput.value?.click()
}

async function fill(slot: ImageSlot, file: File) {
  sending.value += 1
  try {
    await fillImageSlot(slot, file)
  } finally {
    sending.value -= 1
  }
}

async function onPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // 同じファイルをもう一度選べるように
  const where = picking
  picking = null
  // 保存の途中で画像が足されないように
  if (!file || !where || sending.value > 0 || submitting.value) return

  if (where.kind === 'header') {
    delete errors.value.headerImageKey
    await fill(header, file)
  } else if (where.kind === 'block') {
    const block = blocks.value.find((item) => item.id === where.id)
    if (block?.type !== 'image') return
    delete errors.value[errorKey(block.id)]
    await fill(block.slot, file)
  } else {
    if (full.value || imagesFull.value) return
    const block = newBlock('image')
    if (block.type !== 'image') return
    add(block, where.index)
    activeId.value = block.id
    void focusOn(fieldSelector(block.id))
    await fill(block.slot, file)
  }
}

function removeHeader() {
  delete errors.value.headerImageKey
  clearImageSlot(header)
  void focusOn('[data-test="pick-header-image"]')
}

// ---- 本・題名・本文の数・プレビュー ----

const pickingBook = ref(false)
const titleLength = computed(() => countCharacters(trimContent(title.value)))
const bodyLength = computed(() => countBody(blocks.value))
const numbers = new Intl.NumberFormat('ja-JP')

const previewing = ref(false)
const preview = computed(() => (previewing.value ? toPreview(currentDraft()) : null))
// プレビューの間は書く欄が隠れる。出す場所が外れたら書く欄へ戻して、赤い字を見せる
watch(
  () => placeField.value?.droppedFrom,
  (now, before) => {
    if (before === undefined && now !== undefined) previewing.value = false
  },
)

// ---- 公開・保存 ----

const saved = ref(false)
let left = false // 返事を待つ間に画面を離れた
onUnmounted(() => (left = true))

// ログアウト・期限切れ（auth.user がいない）では聞かない
const needsConfirm = () =>
  !saved.value && auth.user !== null && (sending.value > 0 || lost || changed() || placeChanged())
const { confirming: leaving, discard } = useLeaveGuard(needsConfirm, { onUpdate: true })
useUnloadGuard(needsConfirm)

const sendDisabled = computed(
  () => saved.value || submitting.value || sending.value > 0 || bodyLength.value > BODY_MAX,
)

// 公開の確認。出す場所は、開いたときのものを覚えて、そこへ送る
// （開いている間に読み込みが終わって変わっても、見せた所と違う所へ公開しない）
const confirmOpen = ref(false)
const asked = shallowRef<GroupOption | null>(null)
// 確認を開くときに出す場所が外れていたら、そのグループの名前（分からなければ空の文字）
const askedDropped = ref<string>()
const confirmMessage = computed(() => {
  const from = askedDropped.value
  if (from === undefined) {
    return `この記事を公開しますか？（出す場所：${asked.value?.name ?? '自分のタイムライン'}）`
  }
  const name = from ? `「${from}」` : '選んでいたグループ'
  return `${name}には公開できません。自分のタイムラインに公開すると、ログインしている人全員が見られます。公開しますか？`
})
const requestKey = createRequestKey()

const articleInput = (): ArticleInput => ({
  title: title.value,
  headerImageKey: header.image?.key ?? null,
  blocks: toBlockInputs(blocks.value),
  bookId: bookId(),
})

function onSubmit() {
  if (sendDisabled.value || !check()) return
  if (editing) return save()
  asked.value = place.value
  askedDropped.value = placeField.value?.droppedFrom
  confirmOpen.value = true
}

async function cancelConfirm() {
  confirmOpen.value = false
  await focusSubmit()
}

// 失敗の code。useForm の onFailure には status しか届かないので、ここで覚える
let failedCode = ''

// 断られたら、選べる場所を読み直してから失敗を出す。自動では送り直さない
// （グループの人だけに見せる文が、全員に公開されてしまう）
async function request<T>(groupId: number | null, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    failedCode = toApiError(error).code
    if (failedCode === 'NOT_GROUP_MEMBER' && groupId !== null) {
      emitGroupRefused(groupId)
      await placeField.value?.reload()
    }
    throw error
  }
}

const limitReached = ref(false) // 下書きが20件あって断られた
const draftsHref = router.resolve(ARTICLE_DRAFTS_PATH).href

// 送る前の片付け
function startSending(by: 'draft' | 'publish') {
  action.value = by
  failedCode = ''
  limitReached.value = false
}

// 下書きが消えていた。文は残して、次の保存で新しく作る
function forgetDraft() {
  draftId.value = null
  savedAt.value = null
  lost = true
  message.value =
    'この下書きは見つかりません。もう一度「下書き保存」を押すと、新しい下書きとして保存します'
}

// 送って失敗したあとの片付け。確認を閉じ、誤りがあれば書く欄を出して移れるようにする
function onFailure() {
  if (failedCode === 'DRAFT_NOT_FOUND') forgetDraft()
  if (failedCode === 'DRAFT_LIMIT_REACHED') limitReached.value = true
  confirmOpen.value = false
  if (Object.keys(errors.value).length > 0) previewing.value = false
}

// 欄の誤りでなければ、押したボタンへ戻す。ブロック全体の誤りは移れる欄がないので、
// ボタンへ戻してから誤りの所を見せる
async function afterFailure() {
  if (leaving.value) return // 「破棄しますか？」の後ろへ移らない
  if (message.value || Object.keys(errors.value)[0] === 'blocks') await focusPressed()
  if (!message.value) await focusError()
}

async function publish() {
  if (!confirmOpen.value || submitting.value || saved.value) return
  const groupId = asked.value?.id ?? null
  const me = auth.user?.id
  sentIds.value = blocks.value.map((block) => block.id)
  startSending('publish')
  await submit(
    {},
    async () => {
      const input = { ...articleInput(), groupId }
      // 返事が途切れて、同じ内容のまま押し直しても、2件にならない
      // 番号を作るもとに draftId は入れない。公開できたのに返事が途切れ、押し直すときに
      // 下書きがもうなくても、同じ番号でサーバーが前の記事を返せる
      const id = draftId.value
      const created = await request(groupId, () =>
        createArticle({
          ...input,
          ...(id !== null && { draftId: id }),
          requestKey: requestKey.keyFor(input),
        }),
      )
      saved.value = true
      confirmOpen.value = false
      requestKey.clear()
      // 返事を待つ間に別の人になっていたら、何も出さない・動かさない
      if (auth.user?.id !== me) return
      emitPostEvent({ type: 'created', post: created })
      snackbar.show(
        created.group ? `${created.group.name}に記事を公開しました` : '記事を公開しました',
      )
      if (left) return
      // 「破棄しますか？」を出している間に公開できたら、行こうとした画面へ
      if (leaving.value) return discard()
      await router.replace(`/posts/${created.id}`)
    },
    onFailure,
  )
  if (!saved.value && !left) await afterFailure()
}

// 下書き保存。空でもよい。返事を待つ間は欄を押せなくするので、打った文は消えない
async function saveDraft() {
  if (editing || sendDisabled.value || !check({ draft: true })) return
  const id = draftId.value
  const groupId = place.value?.id ?? null
  // 出す場所が外れている間は groupId を送らず、下書きの出す場所を残す
  const keepPlace = id !== null && dropped()
  const me = auth.user?.id
  let failed = false
  let stayed = false
  startSending('draft')
  await submit(
    {},
    async () => {
      const input = articleInput()
      const result = await request(keepPlace ? null : groupId, () =>
        id === null
          ? createArticleDraft({ ...input, groupId })
          : updateArticleDraft(id, { ...input, ...(!keepPlace && { groupId }) }),
      )
      if (auth.user?.id !== me) return
      draftId.value = result.id
      savedAt.value = result.updatedAt
      lost = false
      // 待つ間に場所の読み込みが終わって place が変わることがあるので、送った値を覚える
      if (!keepPlace) savedPlaceId = groupId
      applySavedImages(currentDraft(), result)
      // 消した画像はサーバーからもなくなるので、「元に戻す」を出さない
      if (removed.value?.block.type === 'image') removed.value = null
      opened = snapshot(currentDraft(), bookId())
      snackbar.show('下書きを保存しました')
      if (left) return
      if (leaving.value) return discard()
      stayed = true
      if (id !== null) return
      emit('drafted', result.id)
      // 移れなくても、保存はできている
      await router.replace(editDraftPath(result.id)).catch(() => {})
    },
    () => {
      failed = true
      onFailure()
    },
  )
  if (left) return
  if (failed) return afterFailure()
  // 押せなくした間にフォーカスが外れたら、ボタンへ戻す
  await nextTick()
  if (stayed && document.activeElement === document.body) await focusPressed()
}

// 「←」で編集の画面に戻らないように、投稿の詳細から来たときは戻り、ほかは置きかえて移る
async function goToPost(id: number) {
  const path = `/posts/${id}`
  const { back } = router.options.history.state
  if (typeof back === 'string' && back.split('?')[0] === path) router.back()
  else await router.replace(path)
}

// 開いたときから変えた項目だけ（別のタブで画像を替えたとき、題名だけの保存が失敗しないように）
function changedInput(): Partial<ArticleInput> {
  const before = JSON.parse(opened) as unknown[]
  const after = JSON.parse(snapshot(currentDraft(), bookId())) as unknown[]
  const differs = (index: number) => JSON.stringify(before[index]) !== JSON.stringify(after[index])
  const input = articleInput()
  return {
    ...(differs(0) && { title: input.title }),
    ...(differs(1) && { headerImageKey: input.headerImageKey }),
    ...(differs(2) && { blocks: input.blocks }),
    ...(differs(3) && { bookId: input.bookId }),
  }
}

async function save() {
  if (target.mode !== 'edit') return
  const { id } = target.post
  const changes = changedInput()
  if (Object.keys(changes).length === 0) {
    saved.value = true
    return goToPost(id)
  }
  const me = auth.user?.id
  await submit(
    {},
    async () => {
      const updated = await updateArticle(id, changes)
      saved.value = true
      if (auth.user?.id !== me) return
      emitPostEvent({ type: 'updated', post: updated })
      snackbar.show('記事を更新しました')
      if (left) return
      if (leaving.value) return discard()
      await goToPost(id)
    },
    onFailure,
  )
  if (!saved.value && !left) await afterFailure()
}
</script>

<template>
  <div ref="root">
    <form ref="form" class="editor article-editor" novalidate @submit.prevent>
      <ArticleEditorBar :title="editing ? '記事の編集' : '記事を書く'" @close="goBack">
        <!-- 文字だけのボタンは左右を詰めて、600px の列で題名が切れないようにする -->
        <v-btn
          v-if="!isMobile && !editing"
          class="px-1"
          variant="text"
          color="primary"
          data-test="open-drafts"
          :to="ARTICLE_DRAFTS_PATH"
        >
          下書きの一覧
        </v-btn>
        <v-btn
          v-if="!isMobile"
          class="px-1"
          variant="text"
          color="primary"
          data-test="toggle-preview"
          @click="previewing = !previewing"
        >
          {{ previewing ? '編集に戻る' : 'プレビュー' }}
        </v-btn>
        <v-menu v-if="isMobile">
          <template #activator="{ props: menu }">
            <v-btn
              v-bind="menu"
              :icon="mdiDotsHorizontal"
              variant="text"
              size="small"
              aria-label="記事のメニュー"
              data-test="editor-menu"
            />
          </template>
          <v-list>
            <v-list-item data-test="toggle-preview" @click="previewing = !previewing">
              <v-list-item-title>
                {{ previewing ? '編集に戻る' : 'プレビュー' }}
              </v-list-item-title>
            </v-list-item>
            <v-list-item v-if="!editing" data-test="open-drafts" :to="ARTICLE_DRAFTS_PATH">
              <v-list-item-title>下書きの一覧</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
        <v-btn
          v-if="!editing"
          variant="outlined"
          color="primary"
          rounded="pill"
          data-test="save-draft"
          :loading="submitting && action === 'draft'"
          :disabled="sendDisabled"
          @click="saveDraft"
        >
          下書き保存
        </v-btn>
        <v-btn
          color="primary"
          rounded="pill"
          data-test="submit-article"
          :loading="submitting && action === 'publish'"
          :disabled="sendDisabled"
          @click="onSubmit"
        >
          {{ editing ? '保存する' : '公開する' }}
        </v-btn>
        <template #below>
          <v-alert v-if="message" type="error" variant="tonal" density="compact" class="ma-2">
            {{ message }}
            <!-- 書いている画面を残したまま、いらない下書きを消せるように -->
            <a
              v-if="limitReached"
              class="drafts-tab"
              :href="draftsHref"
              target="_blank"
              rel="noopener"
              data-test="open-drafts-tab"
            >
              下書きの一覧を新しいタブで開く
            </a>
          </v-alert>
        </template>
      </ArticleEditorBar>

      <div v-show="!previewing" class="fields">
        <p v-if="target.mode === 'edit'" class="fixed-place" data-test="fixed-place">
          出す場所：<PlaceName
            :name="target.post.group?.name ?? '自分のタイムライン'"
            :approval="target.post.group?.joinPolicy === 'approval'"
          />
        </p>
        <PostPlaceField
          v-else
          ref="placeField"
          v-model="place"
          :disabled="submitting"
          :initial-dropped="target.dropped"
        />

        <div v-if="book" class="book" data-test="attached-book">
          <BookCover :title="book.title" />
          <span class="book-text">
            <span class="book-title">{{ book.title }}</span>
            <small v-if="book.authors" class="muted">{{ book.authors }}</small>
          </span>
          <v-btn
            :icon="mdiClose"
            variant="text"
            size="small"
            aria-label="本を外す"
            data-test="remove-book"
            :disabled="submitting"
            @click="book = null"
          />
        </div>
        <div>
          <v-btn
            variant="text"
            color="primary"
            data-test="attach-book"
            :prepend-icon="mdiBookPlusOutline"
            :disabled="submitting"
            @click="pickingBook = true"
          >
            本を付ける
          </v-btn>
        </div>

        <div class="header-image" :aria-busy="header.uploading ? 'true' : undefined">
          <template v-if="header.image">
            <p v-if="isBroken(header.image.url)" class="broken">画像を表示できません</p>
            <img v-else :src="header.image.url" alt="" @error="markBroken(header.image.url)" />
            <div class="header-tools">
              <v-btn
                variant="outlined"
                color="primary"
                size="small"
                data-test="pick-header-image"
                :loading="header.uploading"
                :disabled="pickDisabled"
                @click="openPicker({ kind: 'header' })"
              >
                画像を変える
              </v-btn>
              <v-btn
                variant="text"
                size="small"
                data-test="remove-header-image"
                :disabled="submitting"
                @click="removeHeader"
              >
                画像を外す
              </v-btn>
            </div>
          </template>
          <v-btn
            v-else
            class="pick-header"
            variant="outlined"
            color="primary"
            block
            data-test="pick-header-image"
            :prepend-icon="mdiImagePlusOutline"
            :loading="header.uploading"
            :disabled="pickDisabled"
            @click="openPicker({ kind: 'header' })"
          >
            ＋ 見出し画像を選ぶ
          </v-btn>
          <p v-if="header.error || errors.headerImageKey" role="alert" class="error">
            {{ header.error || errors.headerImageKey }}
          </p>
        </div>

        <div>
          <v-text-field
            v-model="title"
            class="title"
            name="title"
            aria-label="題名"
            placeholder="題名を入力"
            :disabled="submitting"
            :error-messages="errors.title"
            hide-details="auto"
            @keydown.enter.prevent
          />
          <p class="count" :class="{ over: titleLength > TITLE_MAX }" data-test="title-count">
            {{ titleLength }}/{{ TITLE_MAX }}
          </p>
        </div>

        <div>
          <template v-for="(block, index) in blocks" :key="block.id">
            <div v-if="removed?.index === index" class="removed" data-test="removed-block">
              <span>{{ BLOCK_LABELS[removed.block.type] }}を消しました</span>
              <v-btn
                variant="text"
                color="primary"
                size="small"
                data-test="restore-block"
                :disabled="submitting"
                @click="restoreBlock"
              >
                元に戻す
              </v-btn>
            </div>
            <div class="insert">
              <v-btn
                :icon="mdiPlus"
                variant="text"
                size="x-small"
                aria-label="ここにブロックを足す"
                data-test="insert-block"
                :aria-expanded="openAt === block.id"
                :disabled="submitting"
                @click="openAt = openAt === block.id ? null : block.id"
              />
            </div>
            <ArticleAddButtons
              v-if="openAt === block.id"
              :full="full"
              :images-full="imagesFull"
              :disabled="submitting"
              :pick-disabled="pickDisabled"
              @add="(type) => addBlock(type, index)"
            />
            <ArticleBlockEditor
              :block="block"
              :index="index"
              :last="index === blocks.length - 1"
              :error="blockError(block.id)"
              :disabled="submitting"
              :pick-disabled="pickDisabled"
              :show-controls="!isMobile || activeId === block.id"
              @update="(text) => updateBlock(index, text)"
              @move="(step) => moveBlock(block.id, step)"
              @remove="removeBlock(block.id)"
              @pick="openPicker({ kind: 'block', id: block.id })"
              @activate="activeId = block.id"
            />
          </template>
          <div v-if="removed?.index === blocks.length" class="removed" data-test="removed-block">
            <span>{{ BLOCK_LABELS[removed.block.type] }}を消しました</span>
            <v-btn
              variant="text"
              color="primary"
              size="small"
              data-test="restore-block"
              :disabled="submitting"
              @click="restoreBlock"
            >
              元に戻す
            </v-btn>
          </div>
        </div>

        <div>
          <p v-if="errors.blocks" role="alert" class="error" data-test="blocks-error">
            {{ errors.blocks }}
          </p>
          <ArticleAddButtons
            :full="full"
            :images-full="imagesFull"
            :disabled="submitting"
            :pick-disabled="pickDisabled"
            @add="(type) => addBlock(type, blocks.length)"
          />
        </div>

        <input
          ref="fileInput"
          type="file"
          class="d-none"
          :accept="IMAGE_TYPES.join()"
          aria-label="画像を選ぶ"
          @change="onPicked"
        />
      </div>

      <ArticlePreview v-if="preview" class="preview-area" :article="preview" :book="book" />

      <div class="footer">
        <span v-if="savedAt" data-test="saved-at">{{ formatSavedAt(savedAt) }}</span>
        <p
          class="body-count"
          :class="{
            warning: BODY_MAX - bodyLength <= 500 && bodyLength <= BODY_MAX,
            over: bodyLength > BODY_MAX,
          }"
          data-test="body-count"
        >
          本文 {{ numbers.format(bodyLength) }} / {{ numbers.format(BODY_MAX) }}
        </p>
      </div>
    </form>

    <!-- モーダルは body の下に出るので、中のフォームは入れ子にならない -->
    <BookPickerDialog v-model="pickingBook" @pick="book = $event" />
    <ConfirmDialog
      :model-value="confirmOpen"
      :message="confirmMessage"
      confirm-label="公開する"
      :loading="submitting"
      @update:model-value="cancelConfirm"
      @confirm="publish"
    />
    <ConfirmDialog
      v-model="leaving"
      message="保存していない変更があります。破棄しますか？"
      confirm-label="破棄する"
      danger
      @confirm="discard"
    />
  </div>
</template>

<style>
/* 上の帯と下の文字数は固定なので、キーボードで移った欄がその下に隠れないようにする。
   textarea には scroll-margin が効かないので、ページ全体の余白で指定する（この画面がある間だけ） */
html:has(.article-editor) {
  scroll-padding-block: 88px 80px;
}
/* 帯の下に失敗の文が出ている間は、帯が伸びる。320px で長い文（リンク付きを含む）は 193px になる */
html:has(.article-editor .editor-bar .v-alert) {
  scroll-padding-top: 208px;
}
</style>

<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
}
.fields {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 16px;
}
.preview-area {
  flex: 1;
  min-width: 0;
}
.fixed-place {
  display: flex;
  align-items: center;
  min-width: 0;
  margin: 0;
  white-space: nowrap; /* 長いグループ名でも「出す場所：」は折らず、名前を「…」で切る */
}
.book {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}
.book-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.book-title {
  font-weight: 700;
}
.muted {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.header-image img {
  display: block;
  width: 100%;
  max-height: 320px;
  object-fit: contain;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
}
.header-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.pick-header {
  min-height: 96px;
  border-style: dashed;
}
.broken {
  margin: 0;
  font-size: 0.8125rem;
}
.title :deep(input) {
  font-family: 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif;
  font-size: 1.25rem;
}
.count {
  margin: 2px 0 0;
  font-size: 0.8125rem;
  text-align: right;
}
.error {
  margin: 4px 0 0;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
}
.insert {
  display: flex;
  justify-content: center;
}
.removed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 12px;
  padding: 4px 8px;
  border: 1px dashed rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  font-size: 0.8125rem;
}
/* 長い記事のどこにいても見えるように、下に固定する。左は保存した時刻、右は文字数 */
.footer {
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  padding: 8px 16px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
  font-size: 0.8125rem;
}
.body-count {
  margin: 0 0 0 auto;
}
.drafts-tab {
  display: block;
  margin-top: 4px;
  color: inherit;
}
.warning {
  color: #8a6100;
  font-weight: 700;
}
.over {
  color: rgb(var(--v-theme-error));
  font-weight: 700;
}
</style>
