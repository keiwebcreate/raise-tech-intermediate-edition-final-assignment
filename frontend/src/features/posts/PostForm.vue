<script setup lang="ts">
import { mdiBookPlusOutline, mdiClose, mdiImageOutline, mdiVideoOutline } from '@mdi/js'
import { computed, nextTick, ref, shallowRef, useId, useTemplateRef } from 'vue'

import { useAuthStore } from '@/features/auth/authStore'
import BookCover from '@/features/books/BookCover.vue'
import BookPickerDialog from '@/features/books/BookPickerDialog.vue'
import type { AttachedBook } from '@/features/books/booksApi'
import {
  changedInput,
  emptyEventFields,
  fromEvent,
  toEventInput,
  validateEvent,
  type EventFormFields,
} from '@/features/events/eventForm'
import EventFields from '@/features/events/EventFields.vue'
import { emitGroupRefused } from '@/features/groups/groupEvents'
import type { GroupOption } from '@/features/groups/groupsApi'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import RemainingCount from '@/shared/RemainingCount.vue'
import { createRequestKey } from '@/shared/requestKey'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { countCharacters, trimContent } from '@/shared/text'
import AttachedVideo from './AttachedVideo.vue'
import { placeHint, type DroppedPlace } from './placeHint'
import { emitPostEvent } from './postEvents'
import { IMAGE_TYPES, POST_MAX_LENGTH, VIDEO_TYPE } from './postLimits'
import PostPlaceField from './PostPlaceField.vue'
import { createPost, updatePost, type Post, type PostDetail } from './postsApi'
import { useBrokenImages } from './useBrokenImages'
import { useImageAttachments } from './useImageAttachments'
import { ONE_VIDEO_MESSAGE, useVideoAttachment } from './useVideoAttachment'

// 投稿の入力欄（タイムラインとグループのページの上の欄と、M-01 で共用）。post があれば編集。
// initialBook・initialContent・initialGroup・initialEvent は、新しい投稿にはじめから入れておくもの。
// initialDropped は、はじめから外れているグループ（複製）。notice は入力の上に出す注意。出す場所は新しい投稿だけで選べる（あとから変えられない）。
// fixedGroup は、出す場所を選ばせず、いつもそのグループに出す（グループのページの欄）。
// そのグループが別のグループに替わるときは、呼ぶ側が部品を作り直す（:key）。
// 新しい投稿で kind が event か、イベントの投稿を直すときは、本文は「説明」になり、イベントの欄を出す。
// イベントの項目を直せるのは、詳細の形の post だけ（一覧の event には URL がないので、空で上書きしない）
const props = defineProps<{
  post?: Post | PostDetail
  initialBook?: AttachedBook
  initialContent?: string
  initialGroup?: GroupOption
  initialEvent?: EventFormFields
  initialDropped?: DroppedPlace
  fixedGroup?: GroupOption
  notice?: string
  kind?: 'normal' | 'event'
}>()
// refused：fixedGroup に「投稿できません」と断られた（呼ぶ側がグループを読み直す）
const emit = defineEmits<{ done: []; refused: [] }>()

const inputId = useId()
const hintId = useId()

const auth = useAuthStore()
const snackbar = useSnackbarStore()
// 作成と編集で失敗の文言が違う。この部品は開くたびに作り直す（中で切り替えない）
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: props.post
    ? SAVE_FAILED_MESSAGE
    : '投稿に失敗しました。時間をおいて再度お試しください',
})

const requestKey = createRequestKey() // 新しい投稿だけに使う

const initial = props.post?.content ?? props.initialContent ?? ''
const content = ref(initial)
const trimmed = computed(() => trimContent(content.value))
const remaining = computed(() => POST_MAX_LENGTH - countCharacters(trimmed.value))
// 投稿に付けるのは、画像4枚までか、動画1本（混ぜない）
const MIXED_MESSAGE = '画像と動画は一緒に投稿できません'
const media = props.post?.media ?? []
const attachments = useImageAttachments(media.filter((item) => item.type === 'image'))
const { images, uploading } = attachments
const videoAttachment = useVideoAttachment(media.find((item) => item.type === 'video'))
const { video, changed: videoChanged, blocked: videoBlocked } = videoAttachment
const { isBroken, markBroken } = useBrokenImages()
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const videoInput = useTemplateRef<HTMLInputElement>('videoInput')
const videoButton = useTemplateRef<{ $el: HTMLElement }>('videoButton')
const attachedVideo = useTemplateRef<InstanceType<typeof AttachedVideo>>('attachedVideo')
// 画面で分かった誤りか、サーバーが media を断った理由
const mediaError = computed(
  () => attachments.error.value || videoAttachment.error.value || errors.value.media,
)
const mediaKeys = computed(() => {
  const videoKey = videoAttachment.key.value
  return videoKey ? [...attachments.keys.value, videoKey] : attachments.keys.value
})
const mediaChanged = computed(() => attachments.changed.value || videoChanged.value)

// 画像や動画を選び直す・外すときは、前の誤りを消す
function clearMediaErrors() {
  attachments.clearError()
  videoAttachment.clearError()
  delete errors.value.media
}

// 選ばれたファイル。同じファイルをもう一度選べるように、欄は空に戻す
function takeFiles(event: Event): File[] {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  return files
}

function pickImages(event: Event) {
  const files = takeFiles(event)
  if (files.length === 0) return
  clearMediaErrors()
  if (video.value) {
    videoAttachment.error.value = MIXED_MESSAGE
    return
  }
  void attachments.add(files)
}

function removeImage(index: number) {
  clearMediaErrors()
  attachments.remove(index)
}

// 1本付いていれば、選ぶ画面を開かない。サーバーに断られた動画は、選んで入れ替える
function openVideoPicker() {
  if (video.value && video.value.status !== 'rejected') {
    clearMediaErrors()
    videoAttachment.error.value = ONE_VIDEO_MESSAGE
    return
  }
  videoInput.value?.click()
}

function pickVideo(event: Event) {
  const [file] = takeFiles(event)
  if (!file) return
  clearMediaErrors()
  if (images.value.length > 0 || uploading.value) {
    videoAttachment.error.value = MIXED_MESSAGE
    return
  }
  void videoAttachment.add(file)
}

// フォーカスは、押したボタンが見えなくなったときだけ動かす
async function removeVideo() {
  const pressed = document.activeElement
  clearMediaErrors()
  videoAttachment.remove()
  await nextTick()
  if (pressed && !pressed.isConnected) videoButton.value?.$el.focus({ preventScroll: true })
}

async function retryVideo() {
  const pressed = document.activeElement
  clearMediaErrors()
  void videoAttachment.retry() // 送り終わるまでは待たない
  await nextTick()
  if (pressed && !pressed.isConnected) attachedVideo.value?.focusRemove()
}

// 画像か動画を送っているあいだと、動画が送れていないあいだは投稿できない
const canSubmit = computed(
  () => trimmed.value !== '' && remaining.value >= 0 && !uploading.value && !videoBlocked.value,
)

// 付ける本（1冊）。表紙の画像は出さず、いつも色カード（N-25）
const book = shallowRef<AttachedBook | null>(props.post?.book ?? props.initialBook ?? null)
const initialBookId = book.value?.id ?? null
const bookChanged = computed(() => (book.value?.id ?? null) !== initialBookId)
const picking = ref(false)

const editingEvent =
  props.post?.event && 'participantsPreview' in props.post.event ? props.post.event : null
// 出す場所（null は自分のタイムライン）。閉じる前の確認には数えない
const initialPlace = props.initialGroup ?? null // 投稿できたら、ここへ戻す
const place = shallowRef<GroupOption | null>(initialPlace)
const placeField = useTemplateRef<InstanceType<typeof PostPlaceField>>('placeField')

// 「ふつう」に戻しても、入れた項目は残す（送らないだけ）
const isEvent = computed(() => (props.post ? editingEvent !== null : props.kind === 'event'))
// はじめの欄。入力のたびに欄は丸ごと入れ替わるので、書き換わらない
const initialEventFields = editingEvent
  ? fromEvent(editingEvent)
  : (props.initialEvent ?? emptyEventFields())
const eventFields = ref(initialEventFields)
// 直すときだけ、はじめの欄と比べる
const eventBefore = editingEvent ? initialEventFields : undefined

// 出す場所が「自分のタイムライン」に戻ったあとは、送る前に確かめる
// （グループの人だけに見せるつもりの文を、気づかずに全員へ出さない）
const confirming = ref(false)
const confirmFrom = ref('') // 外れたグループの名前
// 確認の「投稿する」は M-01 の「投稿する」と重なることがあるので、開いてすぐは押せなくする
const CONFIRM_DELAY_MS = 400
const sendButton = useTemplateRef<{ $el: HTMLElement }>('sendButton')

function onSubmit() {
  return send(false)
}

// 投稿か保存の API を呼び、できたら片付ける。失敗は submit（useForm）が受ける
async function save() {
  if (props.post) {
    // イベントは、変えた項目だけを送る。何も変えていなければ、event ごと送らない
    const changes = eventBefore ? changedInput(eventBefore, eventFields.value) : {}
    const saved = await updatePost(props.post.id, {
      content: content.value,
      bookId: bookChanged.value ? (book.value?.id ?? null) : undefined,
      media: mediaChanged.value ? mediaKeys.value : undefined,
      ...(Object.keys(changes).length > 0 && { event: changes }),
    })
    emitPostEvent({ type: 'updated', post: saved })
    snackbar.show('投稿を更新しました')
  } else {
    const { value: keys } = mediaKeys
    const input = {
      content: content.value,
      bookId: book.value?.id,
      media: keys.length > 0 ? keys : undefined,
      ...(isEvent.value && { event: toEventInput(eventFields.value) }),
      groupId: props.fixedGroup?.id ?? place.value?.id,
    }
    // 返事が途切れて、同じ内容のまま押し直しても、2件にならない
    const created = await create({ ...input, requestKey: requestKey.keyFor(input) })
    requestKey.clear()
    emitPostEvent({ type: 'created', post: created })
    snackbar.show(created.group ? `${created.group.name}に投稿しました` : '投稿しました')
    content.value = ''
    book.value = null // 上の入力欄は開いたまま。次の投稿に付いていかないように
    attachments.reset()
    videoAttachment.reset()
    place.value = initialPlace
    placeField.value?.clearDropped()
  }
  emit('done')
}

// confirmed は、確認の「投稿する」を選んだあと
async function send(confirmed: boolean) {
  // 送っている間の送り直しでは、確認も出さない
  if (!canSubmit.value || submitting.value) return
  const invalid = isEvent.value ? validateEvent(eventFields.value, new Date(), eventBefore) : {}
  const from = confirmed ? undefined : placeField.value?.droppedFrom
  // 誤りがあるときは確認を出さず、下の submit で欄の下に出す
  if (from !== undefined && Object.keys(invalid).length === 0) {
    confirmFrom.value = from
    confirming.value = true
    return
  }
  // 残っていると、サーバーが断った理由が隠れる
  attachments.clearError()
  videoAttachment.clearError()
  let videoRefused = false
  await submit(invalid, save, () => {
    // 断られた動画はサーバーが消しているので、外すか選び直すまで投稿させない
    if (!errors.value.media || !video.value) return
    videoAttachment.reject()
    videoRefused = true
  })
  if (videoRefused) await focusRemoveVideo()
}

// 「投稿する」にフォーカスがあったか、押せなくなって外れた（body）ときは「動画を外す」へ
async function focusRemoveVideo() {
  await nextTick()
  if (document.activeElement?.contains(sendButton.value?.$el ?? null)) {
    attachedVideo.value?.focusRemove()
  }
}

// 確認を閉じたあとの戻り先は、いつも「投稿する」（開くボタンがないダイアログなので、自分で戻す）
function focusSendButton() {
  sendButton.value?.$el.focus({ preventScroll: true })
}

async function confirmOutside() {
  if (!confirming.value) return // 続けて押しても1回
  confirming.value = false
  const pressed = document.activeElement // 閉じていく確認の中
  await send(true)
  // 送っている間はボタンを押せないので、送れなかったあとで戻す。
  // ほかの所を触っているときや、欄の誤りへ移ったときは動かさない
  await nextTick()
  const active = document.activeElement
  if (active !== pressed && !active?.contains(sendButton.value?.$el ?? null)) return
  // 動画を断られたら「投稿する」は押せないので、「動画を外す」へ
  if (video.value?.status === 'rejected') attachedVideo.value?.focusRemove()
  else focusSendButton()
}

// 「戻る」・Esc・外を押す：何も送らない
async function cancelConfirm() {
  confirming.value = false
  await nextTick()
  focusSendButton()
}

// グループを抜けていて断られたら、選べる場所を読み直して（固定の欄は、呼ぶ側に知らせて）から、
// 失敗を出す。自動では送り直さない（グループの人だけに見せる文が、全員に公開されてしまう）
async function create(input: Parameters<typeof createPost>[0]) {
  try {
    return await createPost(input)
  } catch (error) {
    if (toApiError(error).code === 'NOT_GROUP_MEMBER') {
      if (props.fixedGroup) emit('refused')
      else {
        // 後ろでそのグループのページが開いていれば、読み直せるように
        if (input.groupId !== undefined) emitGroupRefused(input.groupId)
        await placeField.value?.reload()
      }
    }
    throw error
  }
}

const placeholder = computed(() => {
  if (isEvent.value) return '説明'
  return props.fixedGroup ? `${props.fixedGroup.name}に投稿` : 'いまどうしてる？'
})

// 固定の欄は、下の1行を欄の説明にする。誤りの文（欄の id + -messages）も一緒に指す。
// 部品に渡すと部品の指定を上書きするので、固定の欄のときだけ渡す
const describedBy = computed(() => {
  if (!props.fixedGroup) return {}
  const ids = errors.value.content ? [`${inputId}-messages`, hintId] : [hintId]
  return { 'aria-describedby': ids.join(' ') }
})

// 閉じる前の確認に使う
defineExpose({
  dirty: computed(
    () =>
      content.value !== initial ||
      bookChanged.value ||
      mediaChanged.value ||
      uploading.value ||
      JSON.stringify(eventFields.value) !== JSON.stringify(initialEventFields),
  ),
  submitting,
  place, // 記事へ移るときに引き継ぐ出す場所（M-01）
  droppedGroupId: computed(() => placeField.value?.droppedId), // 外れたときは、そのグループ
})
</script>

<template>
  <form ref="form" novalidate @submit.prevent="onSubmit" @keydown.enter="ignoreComposingEnter">
    <v-alert v-if="message" type="error" variant="tonal" class="mb-3">{{ message }}</v-alert>
    <p v-if="notice" class="notice" data-test="notice">{{ notice }}</p>
    <PostPlaceField
      v-if="!post && !fixedGroup"
      ref="placeField"
      v-model="place"
      :disabled="submitting"
      :initial-dropped="initialDropped"
    />
    <div class="composer-row">
      <UserAvatar
        :icon-url="auth.user?.iconUrl ?? null"
        :size="40"
        class="composer-avatar"
        data-test="composer-avatar"
      />
      <v-textarea
        v-bind="describedBy"
        :id="inputId"
        v-model="content"
        name="content"
        :aria-label="isEvent ? '説明' : '本文'"
        :placeholder="placeholder"
        variant="plain"
        rows="3"
        auto-grow
        :readonly="submitting"
        :error-messages="errors.content"
        hide-details="auto"
      />
    </div>
    <p v-if="fixedGroup" :id="hintId" class="fixed-hint" data-test="fixed-place-hint">
      {{ placeHint(fixedGroup.joinPolicy) }}
    </p>
    <ul v-if="images.length > 0" class="images">
      <li
        v-for="(image, index) in images"
        :key="image.key"
        class="image"
        data-test="attached-image"
      >
        <span v-if="isBroken(image.url)" class="broken">画像を表示できません</span>
        <img v-else :src="image.url" :alt="`画像${index + 1}`" @error="markBroken(image.url)" />
        <v-btn
          :icon="mdiClose"
          size="x-small"
          class="remove-image"
          :aria-label="`画像${index + 1}を外す`"
          data-test="remove-image"
          :disabled="submitting"
          @click="removeImage(index)"
        />
      </li>
    </ul>
    <AttachedVideo
      v-if="video"
      ref="attachedVideo"
      :video="video"
      :is-new="videoChanged"
      :posting="submitting"
      @remove="removeVideo"
      @retry="retryVideo"
    />
    <p v-if="mediaError" role="alert" class="media-error" data-test="media-error">
      {{ mediaError }}
    </p>
    <div v-if="book" class="book" data-test="attached-book">
      <BookCover :title="book.title" />
      <span class="book-text">
        <span class="book-title">{{ book.title }}</span>
        <small v-if="book.authors" class="book-authors">{{ book.authors }}</small>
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
    <!-- 部品を残して、「自分で触った日時」を覚えておく -->
    <KeepAlive>
      <EventFields
        v-if="isEvent"
        v-model="eventFields"
        :errors="errors"
        :disabled="submitting"
        :editing="editingEvent !== null"
      />
    </KeepAlive>
    <div class="tools">
      <div class="attach">
        <v-btn
          variant="text"
          color="primary"
          class="media-tool"
          aria-label="画像"
          data-test="attach-image"
          :prepend-icon="mdiImageOutline"
          :loading="uploading"
          :disabled="submitting || uploading || video !== null"
          @click="fileInput?.click()"
        >
          画像
        </v-btn>
        <v-btn
          ref="videoButton"
          variant="text"
          color="primary"
          class="media-tool"
          aria-label="動画"
          data-test="attach-video"
          :prepend-icon="mdiVideoOutline"
          :disabled="submitting || uploading || images.length > 0"
          @click="openVideoPicker"
        >
          動画
        </v-btn>
        <v-btn
          variant="text"
          color="primary"
          class="media-tool"
          aria-label="本を付ける"
          data-test="attach-book"
          :prepend-icon="mdiBookPlusOutline"
          :disabled="submitting"
          @click="picking = true"
        >
          本を付ける
        </v-btn>
        <slot name="tools" />
        <input
          ref="fileInput"
          type="file"
          class="d-none"
          multiple
          :accept="IMAGE_TYPES.join()"
          aria-label="画像を選ぶ"
          @change="pickImages"
        />
        <!-- 画像の欄より後ろに置く（テストは、最初の欄を画像の欄として使う） -->
        <input
          ref="videoInput"
          type="file"
          class="d-none"
          :accept="VIDEO_TYPE"
          aria-label="動画を選ぶ"
          @change="pickVideo"
        />
      </div>
      <RemainingCount :remaining="remaining" />
      <v-btn
        ref="sendButton"
        type="submit"
        color="primary"
        rounded="pill"
        :loading="submitting"
        :disabled="submitting || !canSubmit"
      >
        {{ post ? '保存する' : '投稿する' }}
      </v-btn>
    </div>
    <!-- モーダルは body の下に出るので、中のフォームは入れ子にならない -->
    <BookPickerDialog v-model="picking" @pick="book = $event" />
    <ConfirmDialog
      :model-value="confirming"
      :message="`「${confirmFrom}」のメンバーではなくなったため、グループには投稿できません。自分のタイムラインに投稿すると、ログインしている人全員に公開されます。投稿しますか？`"
      confirm-label="投稿する"
      cancel-label="戻る"
      :confirm-delay-ms="CONFIRM_DELAY_MS"
      @update:model-value="cancelConfirm"
      @confirm="confirmOutside"
    />
  </form>
</template>

<style scoped>
.composer-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.composer-row > :deep(.v-input) {
  flex: 1;
  min-width: 0;
}
.composer-avatar {
  flex: none;
  margin-top: 4px;
}
.notice,
.fixed-hint {
  margin: 0;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.fixed-hint {
  margin-bottom: 8px;
}
.book {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 4px 0 8px;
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
.book-authors {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
/* 4枚までなので、狭い画面でも1段に並べる（1枚は大きくても96px） */
.images {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 96px));
  gap: 8px;
  margin: 4px 0 8px;
  padding: 0;
  list-style: none;
}
.image {
  position: relative;
}
.image img,
.image .broken {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
}
/* 外すボタンと重ならないように、文言は下に寄せる */
.image .broken {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 2px;
  overflow: hidden;
  font-size: 0.6875rem;
  line-height: 1.3;
  text-align: center;
}
/* 小さい見本の画像が隠れないように、外すボタンは小さくする（押せる大きさの 24px は保つ） */
.remove-image {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 24px;
  height: 24px;
  font-size: 0.75rem;
}
.media-error {
  margin: 0 0 4px;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
}
.tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px 16px;
}
/* 「画像」「動画」「本を付ける」は左、残りの文字数と投稿のボタンは右 */
.attach {
  display: flex;
  flex-wrap: wrap;
  margin-right: auto;
}
/* スマホでも1段に収める：間隔を詰め、「画像」「動画」「本を付ける」は絵だけにする（名前は aria-label で読める） */
@media (max-width: 479px) {
  .tools {
    column-gap: 8px;
  }
  .attach .v-btn {
    min-width: 0;
    padding: 0 8px;
  }
  .attach .media-tool :deep(.v-btn__prepend) {
    margin: 0;
  }
  .attach .media-tool :deep(.v-btn__content) {
    display: none;
  }
  /* ページが足したボタン（「イベントを開く」）は、字だけ */
  .attach :deep(.v-btn:not(.media-tool) .v-btn__prepend) {
    display: none;
  }
}
/* とても狭い画面（320px など）は、ページが足したボタンも絵だけにする */
@media (max-width: 359px) {
  /* 絵のボタン3つと「投稿する」が、1段に収まる余白にする（押せる大きさの 24px は超える） */
  .attach .v-btn {
    padding: 0 6px;
  }
  .attach :deep(.v-btn:not(.media-tool) .v-btn__prepend) {
    display: inline-flex;
    margin: 0;
  }
  .attach :deep(.v-btn:not(.media-tool) .v-btn__content) {
    display: none;
  }
  /* 見本が60px ほどになる。2行に収めて、外すボタンと重ねない */
  .image .broken {
    font-size: 0.625rem;
  }
}
</style>
