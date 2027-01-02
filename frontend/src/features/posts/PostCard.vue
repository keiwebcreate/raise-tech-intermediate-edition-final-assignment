<script setup lang="ts">
import {
  mdiAccountGroup,
  mdiCalendarRemoveOutline,
  mdiCommentOutline,
  mdiContentCopy,
  mdiDeleteOutline,
  mdiDotsHorizontal,
  mdiLockOutline,
  mdiPencilOutline,
  mdiRepeatVariant,
} from '@mdi/js'
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'

import ArticleBody from '@/features/articles/ArticleBody.vue'
import ArticleCard from '@/features/articles/ArticleCard.vue'
import ArticleHeading from '@/features/articles/ArticleHeading.vue'
import { articleImages } from '@/features/articles/articleImages'
import { editArticlePath } from '@/features/articles/articleLinks'
import { useAuthStore } from '@/features/auth/authStore'
import BookLink from '@/features/books/BookLink.vue'
import EventCard from '@/features/events/EventCard.vue'
import { cancelEvent, toSummary, type EventDetail } from '@/features/events/eventsApi'
import { canCallOff, canEdit } from '@/features/events/eventStatus'
import { useEventCopy } from '@/features/events/useEventCopy'
import FollowButton from '@/features/follows/FollowButton.vue'
import HashtagText from '@/features/hashtags/HashtagText.vue'
import LikeButton from '@/features/likes/LikeButton.vue'
import RepostButton from '@/features/reposts/RepostButton.vue'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { toApiError, type ApiError } from '@/shared/api/errors'
import { isCardClick } from '@/shared/cardClick'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { formatExact, formatRelative } from '@/shared/date'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useComposerStore } from './composerStore'
import ImageViewer from './ImageViewer.vue'
import { emitPostEvent } from './postEvents'
import { deletePost, fetchPost, type Post, type PostDetail } from './postsApi'
import PostMediaGrid from './PostMediaGrid.vue'
import { useImageViewer } from './useImageViewer'

// 投稿1件（timeline.md 3.1）。detail は投稿の詳細（S-04）の形。
// hideGroup は、グループのページの一覧で「グループ名」を出さない。
// repostedBy は、一覧のリポストの行で、リポストした人を渡す
const props = defineProps<{
  post: Post | PostDetail
  detail?: boolean
  hideGroup?: boolean
  repostedBy?: Post['author']
}>()
// comment：詳細で吹き出しを押した（コメントの入力欄へ移る）。
// event-change・event-stale：申し込み・取り消しの返事が来た・読み直してほしい
const emit = defineEmits<{
  comment: []
  'event-change': [event: EventDetail]
  'event-stale': []
}>()

// 投稿した人のフォローのボタンは、詳細だけに出す
const followTarget = computed(() => {
  const { author } = props.post
  return props.detail && 'following' in author ? author : null
})

const isArticle = computed(() => props.post.type === 'article')
// 詳細で全文があるときだけ。見出し画像と本文の画像は、1つの並びで大きく表示する
const detailArticle = computed(() => {
  const { article } = props.post
  return props.detail && article && 'blocks' in article ? article : null
})
const viewerMedia = computed(() => (detailArticle.value ? articleImages(detailArticle.value) : []))
const { shown, show, close } = useImageViewer()

const router = useRouter()
const snackbar = useSnackbarStore()
const composer = useComposerStore()
const auth = useAuthStore()

const repostedLabel = computed(() => {
  const { repostedBy } = props
  if (!repostedBy) return ''
  return repostedBy.id === auth.user?.id
    ? 'リポストしました'
    : `${repostedBy.displayName}さんがリポスト`
})

const confirming = ref(false)
const removing = ref(false)

// 「…」の中身（event.md 4.6・4.7・4.11）。ふつうの投稿と記事は、本人ならいつでも直せる。
// 複製は、自分が開いたイベントなら、どの状態でも出す
const copyable = computed(() => props.post.mine && !!props.post.event)
const editable = computed(() => {
  const { mine, event } = props.post
  return mine && (!event || canEdit(event))
})
const callable = computed(() => {
  const { mine, event } = props.post
  return mine && !!event && canCallOff(event)
})
// 終わっていない・中止していないイベントを消すと、申し込みも消え、中止として通知される。
// ほかの人の投稿を消せるのはグループの管理者だけなので、誰の投稿かと、管理者として消すことを出す
const deleteMessage = computed(() => {
  const { mine, author, event } = props.post
  const losesApplications = !!event && canCallOff(event)
  const kind = isArticle.value ? '記事' : '投稿'
  const notice = losesApplications ? '。参加者とキャンセル待ちの人には、中止として通知します' : ''
  if (!mine) {
    const applications = losesApplications ? ' 参加の申し込みも消えます' : ''
    return `${author.displayName}さんの${kind}を削除しますか？${applications}（グループの管理者として削除します）${notice}`
  }
  const lost = losesApplications ? 'コメントといいね、参加の申し込み' : 'コメントといいね'
  return `この${kind}を削除しますか？ ${lost}も消えます${notice}`
})

let opening = false // 詳細を読んでいる間は、もう一度読まない
let openedHere = false // このカードから、M-01 を開いている（イベントの編集・複製）
let unmounted = false
onBeforeUnmount(() => {
  unmounted = true
})

// 「編集」。一覧のイベントには URL がないので、詳細を読み直してから開く
async function edit() {
  // 記事は M-01 で開くと本文が空になるので、必ず専用の画面へ移る
  if (isArticle.value) return router.push(editArticlePath(props.post.id))
  const { id, event } = props.post
  if (!event) return composer.openEdit(props.post)
  if (opening || copyingId.value !== null) return
  opening = true
  const viewer = auth.user?.id
  // 待つ間にカードがなくなった・ログイン中の人が替わった・別の M-01 が開いたら、何もしない
  // （M-01 を差し替えると、書きかけの文がこのイベントの投稿に保存されてしまう）
  const gone = () =>
    unmounted || props.post.id !== id || auth.user?.id !== viewer || composer.target !== null
  try {
    const found = await fetchPost(id)
    if (!gone()) openFound(found)
  } catch (error) {
    if (!gone()) editFailed(toApiError(error))
  } finally {
    opening = false
  }
}

function openFound(found: PostDetail) {
  // 自分の投稿でなければ、別の人に切り替わっているかもしれないので、何も知らせない
  if (!found.mine || !found.event) return snackbar.show('読み込みに失敗しました')
  if (canEdit(found.event)) {
    openedHere = true
    return composer.openEdit(found)
  }
  // もう直せない。カードを新しくして、理由を出す
  emitPostEvent({ type: 'updated', post: { ...found, event: toSummary(found.event) } })
  snackbar.show(
    found.event.status === 'canceled'
      ? 'このイベントは中止されました'
      : '開始したイベントは取り消し・変更できません',
  )
}

function editFailed({ code, message }: ApiError) {
  if (code !== 'POST_NOT_FOUND') return snackbar.show('読み込みに失敗しました')
  snackbar.show(message)
  emitPostEvent({ type: 'deleted', id: props.post.id })
}

// 「複製」。「編集」を読んでいる間は始めない
const {
  copyingId,
  copy,
  cancel: cancelCopy,
} = useEventCopy({
  onOpen: () => {
    openedHere = true
  },
})
watch(() => props.post.id, cancelCopy)

function startCopy() {
  if (!opening) void copy(props.post.id)
}

const confirmingCallOff = ref(false)
const callingOff = ref(false)
const root = useTemplateRef<HTMLElement>('root')
// ダイアログは body の下に出るので、中にフォーカスがあるかはクラスで見分ける
const callOffClass = `call-off-confirm-${useId()}`

// ダイアログが閉じたら「…」へ戻す（開くボタンを Vuetify に渡していないので、自分で戻す）。
// フォーカスが行き先を失ったか、閉じるダイアログに残っているときだけ。ほかの所へ移っていたら、動かさない
async function restoreFocus(dialogSelector: string) {
  await nextTick()
  const active = document.activeElement
  if (active !== document.body && !active?.closest(dialogSelector)) return
  root.value?.querySelector<HTMLElement>('.more')?.focus({ preventScroll: true })
}

watch(confirmingCallOff, (open) => {
  if (!open) void restoreFocus(`.${callOffClass}`)
})

// このカードの「編集」「複製」から開いた M-01 が閉じたとき
watch(
  () => composer.target,
  (target) => {
    if (target !== null || !openedHere) return
    openedHere = false
    void restoreFocus('.v-overlay')
  },
)

async function callOff() {
  if (callingOff.value) return
  callingOff.value = true
  try {
    const result = await cancelEvent(props.post.id)
    snackbar.show('イベントを中止しました')
    emitPostEvent({ type: 'updated', post: { ...props.post, event: toSummary(result) } })
  } catch (error) {
    callOffFailed(toApiError(error))
  } finally {
    callingOff.value = false
    confirmingCallOff.value = false
  }
}

function callOffFailed({ status, code, message }: ApiError) {
  const serverFailed = (status ?? 0) >= 500
  snackbar.show(serverFailed ? SAVE_FAILED_MESSAGE : message)
  if (code === 'POST_NOT_FOUND') return emitPostEvent({ type: 'deleted', id: props.post.id })
  // 返事が届かない・サーバーの中の失敗では、実は中止できていることがある。
  // USER_CHANGED は読み直さない（前の人の画面に、ほかの人の情報が入らないように）
  const stale = status === null || serverFailed || status === 409
  if (props.detail && stale && code !== 'USER_CHANGED') emit('event-stale')
}

// カードのどこを押しても詳細へ。ただしリンク・ボタン・メニューの上と、文字を選んでいる間は移らない
function openDetail(event: MouseEvent) {
  if (props.detail || !isCardClick(event)) return
  void router.push(`/posts/${props.post.id}`)
}

async function remove() {
  if (removing.value) return
  removing.value = true
  const done = isArticle.value ? '記事を削除しました' : '投稿を削除しました'
  try {
    await deletePost(props.post.id)
    snackbar.show(done)
    emitPostEvent({ type: 'deleted', id: props.post.id })
  } catch (error) {
    const failure = toApiError(error)
    snackbar.show(
      (failure.status ?? 0) >= 500
        ? '削除に失敗しました。時間をおいて再度お試しください'
        : failure.message,
    )
    // もう消えていた投稿は、一覧からも外す（詳細なら前の画面へ）
    if (failure.code === 'POST_NOT_FOUND') emitPostEvent({ type: 'deleted', id: props.post.id })
  } finally {
    removing.value = false
    confirming.value = false
  }
}
</script>

<template>
  <!-- キーボードでは、日時のリンクから詳細を開ける -->
  <article
    ref="root"
    class="post"
    :class="{ clickable: !detail, 'article-detail': detailArticle }"
    @click="openDetail"
  >
    <!-- 記事の詳細は、見出し画像と題名を、アイコンより上に横いっぱいで出す -->
    <ArticleHeading
      v-if="detailArticle"
      class="article-heading"
      :article="detailArticle"
      @show="show"
    />

    <RouterLink
      :to="`/users/${post.author.username}`"
      class="avatar"
      tabindex="-1"
      aria-hidden="true"
    >
      <UserAvatar :icon-url="post.author.iconUrl" :size="40" />
    </RouterLink>

    <div class="body">
      <RouterLink
        v-if="repostedBy"
        :to="`/users/${repostedBy.username}`"
        class="context muted"
        data-test="reposted-by"
      >
        <v-icon :icon="mdiRepeatVariant" size="16" />
        <span class="context-name">{{ repostedLabel }}</span>
      </RouterLink>

      <RouterLink
        v-if="post.group && !hideGroup"
        :to="`/groups/${post.group.id}`"
        class="context muted"
        data-test="post-group"
        :aria-label="
          post.group.joinPolicy === 'approval' ? `${post.group.name}（承認制）` : undefined
        "
      >
        <v-icon :icon="mdiAccountGroup" size="16" />
        <span class="context-name">{{ post.group.name }}</span>
        <v-icon v-if="post.group.joinPolicy === 'approval'" :icon="mdiLockOutline" size="14" />
      </RouterLink>

      <div class="head">
        <div class="by">
          <RouterLink :to="`/users/${post.author.username}`" class="name" data-test="author">
            {{ post.author.displayName }}
          </RouterLink>
          <RouterLink
            :to="`/users/${post.author.username}`"
            class="muted username"
            data-test="author-username"
            @click.stop
          >
            @{{ post.author.username }}
          </RouterLink>
          <template v-if="!detail">
            <RouterLink
              :to="`/posts/${post.id}`"
              class="muted time"
              :title="formatExact(post.createdAt)"
            >
              <time :datetime="post.createdAt">{{ formatRelative(post.createdAt) }}</time>
            </RouterLink>
            <span v-if="post.editedAt" class="muted">編集済み</span>
          </template>
        </div>

        <FollowButton v-if="followTarget" :user="followTarget" class="ml-auto" />

        <v-menu v-if="post.mine || post.canDelete" location="bottom end">
          <template #activator="{ props: menu }">
            <v-btn
              v-bind="menu"
              class="more"
              :icon="mdiDotsHorizontal"
              variant="text"
              size="small"
              density="comfortable"
              aria-label="投稿のメニュー"
              data-test="menu"
            />
          </template>
          <v-list density="compact">
            <v-list-item
              v-if="editable"
              :prepend-icon="mdiPencilOutline"
              data-test="edit"
              @click="edit"
            >
              編集
            </v-list-item>
            <v-list-item
              v-if="copyable"
              :prepend-icon="mdiContentCopy"
              data-test="copy"
              @click="startCopy"
            >
              複製
            </v-list-item>
            <v-list-item
              v-if="callable"
              :prepend-icon="mdiCalendarRemoveOutline"
              data-test="call-off"
              @click="confirmingCallOff = true"
            >
              中止する
            </v-list-item>
            <v-list-item
              v-if="post.canDelete"
              :prepend-icon="mdiDeleteOutline"
              base-color="error"
              data-test="delete"
              @click="confirming = true"
            >
              削除
            </v-list-item>
          </v-list>
        </v-menu>
      </div>

      <p v-if="detailArticle" class="muted exact">
        <time :datetime="post.createdAt">{{ formatExact(post.createdAt) }}</time>
        <span v-if="post.editedAt"> · 編集済み</span>
        ·
        <span data-test="reading-time">約{{ detailArticle.readingMinutes }}分で読めます</span>
      </p>

      <!-- 本文から後ろ。記事の詳細では、アイコンの下まで広げる -->
      <div class="rest">
        <ArticleBody v-if="detailArticle" :article="detailArticle" @show="show" />
        <ArticleCard v-else-if="post.article" :post-id="post.id" :article="post.article" />
        <p v-else-if="post.content !== null" class="content" data-test="content">
          <HashtagText :text="post.content" />
        </p>

        <PostMediaGrid v-if="post.media.length > 0" :media="post.media" />

        <!-- イベントでは、本は課題本としてカードの中に出す -->
        <EventCard
          v-if="post.event"
          :post-id="post.id"
          :event="post.event"
          :book="post.book"
          :detail="detail"
          @event-change="(changed) => emit('event-change', changed)"
          @event-stale="emit('event-stale')"
        />
        <BookLink v-else-if="post.book" :book="post.book" />

        <p v-if="detail && !detailArticle" class="muted exact">
          <time :datetime="post.createdAt">{{ formatExact(post.createdAt) }}</time>
          <span v-if="post.editedAt"> · 編集済み</span>
        </p>

        <div class="actions">
          <!-- 一覧では詳細へ。詳細では入力欄へ。数は 0 でも出す -->
          <v-btn
            class="comment-count"
            variant="text"
            size="small"
            density="comfortable"
            min-width="32"
            :to="detail ? undefined : `/posts/${post.id}`"
            :prepend-icon="mdiCommentOutline"
            :aria-label="`コメント ${post.commentCount} 件`"
            data-test="comment-count"
            @click="detail && emit('comment')"
          >
            {{ post.commentCount }}
          </v-btn>
          <RepostButton :post="post" />
          <LikeButton :post="post" />
        </div>
      </div>
    </div>

    <ImageViewer
      v-if="detailArticle"
      :media="viewerMedia"
      :index="shown"
      @move="shown = $event"
      @close="close"
    />

    <ConfirmDialog
      v-model="confirming"
      :message="deleteMessage"
      confirm-label="削除する"
      danger
      :loading="removing"
      @confirm="remove"
    />
    <ConfirmDialog
      v-if="post.mine && post.event"
      v-model="confirmingCallOff"
      message="このイベントを中止しますか？ 中止は取り消せません。参加者とキャンセル待ちの人に通知します"
      confirm-label="中止する"
      cancel-label="戻る"
      danger
      :loading="callingOff"
      :content-class="callOffClass"
      @confirm="callOff"
    />
  </article>
</template>

<style scoped>
.post {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.post.clickable {
  cursor: pointer;
}
.post.clickable:hover {
  background: rgba(var(--v-theme-primary), 0.03);
}
/* 記事の詳細：1段目に見出し画像と題名、2段目にアイコンと名前。本文はアイコンの下から横いっぱい */
.article-detail {
  flex-wrap: wrap;
}
.article-detail .article-heading {
  flex: 0 0 100%;
  min-width: 0;
}
.article-detail .rest {
  margin-left: -52px; /* アイコン 40px ＋ 間 12px */
}
.avatar {
  flex: none;
  align-self: flex-start;
  color: inherit;
}
.body {
  flex: 1;
  min-width: 0;
}
/* カードの上の「リポストした人」と「グループ名」。長い名前は折り返す。
   2つ並ぶときも縦に積み、押せるのは文字の幅だけにする */
.context {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  width: fit-content;
  max-width: 100%;
  min-height: 24px; /* 押せる広さ */
  font-size: 0.8125rem;
  font-weight: 700;
  line-height: 1.5;
  text-decoration: none;
}
.context:hover .context-name {
  text-decoration: underline;
}
.context .v-icon {
  flex: none;
  margin-top: 2px;
}
.context-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.by {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
  min-width: 0;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.name {
  color: inherit;
  font-weight: 700;
  font-size: 0.9375rem;
  text-decoration: none;
}
.name:hover {
  text-decoration: underline;
}
.muted {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.time,
.username {
  text-decoration: none;
}
.time:hover,
.username:hover {
  text-decoration: underline;
}
.content {
  margin: 2px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  flex-wrap: wrap; /* 320px で数が多いとき、はみ出させない */
  align-items: center;
  gap: 16px;
  margin: 4px 0 -4px -4px; /* 左端の絵を、本文の左の端にそろえる */
}
.comment-count {
  min-height: 24px; /* 押せる広さ */
  padding: 0 4px;
  letter-spacing: normal;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.exact {
  margin: 8px 0 0;
  font-size: 0.875rem;
}
</style>
