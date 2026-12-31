<script setup lang="ts">
import { mdiCalendarPlusOutline, mdiFileDocumentEditOutline } from '@mdi/js'
import { computed, nextTick, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { useRouter } from 'vue-router'

import { newArticleLink } from '@/features/articles/articleLinks'
import { useComposerStore } from '@/features/posts/composerStore'
import PostForm from '@/features/posts/PostForm.vue'
import PostList from '@/features/posts/PostList.vue'
import UserAvatar from '@/features/users/UserAvatar.vue'
import { toApiError, type ApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useFabGroupStore } from '@/shared/layout/fabGroupStore'
import { useScreenWidth } from '@/shared/layout/useScreenWidth'
import { useSnackbarStore } from '@/shared/snackbarStore'
import GroupLoadState from './GroupLoadState.vue'
import GroupMark from './GroupMark.vue'
import GroupMemberList from './GroupMemberList.vue'
import GroupPolicy from './GroupPolicy.vue'
import { fetchGroup, joinGroup, leaveGroup, type Group } from './groupsApi'
import {
  canSeeMembers,
  doneMessage,
  groupAction,
  isMember,
  toOption,
  type GroupAction,
} from './groupStatus'
import { useGroupContents } from './useGroupContents'
import { actionFailureMessage } from './useRouteGroup'

// グループのページ（S-12）
type Sendable = Exclude<GroupAction, 'settings'>

const BUTTONS = {
  join: { label: '参加する', color: 'primary', variant: 'flat' },
  request: { label: '参加を申請する', color: 'primary', variant: 'flat' },
  withdraw: { label: '申請を取り下げる', color: 'primary', variant: 'outlined' },
  leave: { label: '退会する', color: 'error', variant: 'outlined' },
  settings: { label: '設定', color: 'primary', variant: 'outlined' },
} as const

const snackbar = useSnackbarStore()
const composer = useComposerStore()
const router = useRouter()
const fab = useFabGroupStore()
const { isMobile } = useScreenWidth()

const acting = ref(false) // 立場のボタンの返事を待っている
const confirmingLeave = ref(false)
const leaveMessage = ref('') // 確認を開いたときの文。閉じる途中で変わらないように持つ
const checkFailed = ref(false) // 退会の確認の前に、グループを読めなかった
const leftByChoice = ref(false) // 自分で退会した（書きかけがあっても、入力欄を残さない）
const confirmingArticle = ref(false) // 上の欄の書きかけを捨てて、記事を書くかの確認

const {
  group,
  state,
  visit,
  reload,
  showNotFound,
  tab,
  setTab,
  posts,
  events,
  members,
  startRead,
  renew,
  change,
  forget,
  recheckAfterRefusal,
} = useGroupContents(() => {
  acting.value = false
  confirmingLeave.value = false
  checkFailed.value = false
  leftByChoice.value = false
  confirmingArticle.value = false
})

const action = computed(() => (group.value ? groupAction(group.value) : null))
const button = computed(() => (action.value ? BUTTONS[action.value] : null))
const locked = computed(() => group.value !== null && !canSeeMembers(group.value))
const option = computed(() => (group.value ? toOption(group.value) : undefined))
const member = computed(() => !!group.value && isMember(group.value))
// 続きを「メンバーだけ」と断られた
const refused = (list: { moreError: ApiError | null }) =>
  list.moreError?.code === 'GROUP_MEMBERS_ONLY'

// 上の入力欄。スマホは右下の「＋」がその役目。
// 書いている途中で外されたら、書きかけがある間は残す（コピーできるように）
const postForm = useTemplateRef<InstanceType<typeof PostForm>>('postForm')
const showComposer = computed(
  () =>
    !isMobile.value && (member.value || (!leftByChoice.value && postForm.value?.dirty === true)),
)

// 「記事を書く」。上の欄の書きかけは、画面を移ると消えるので確かめる
function writeArticle() {
  if (postForm.value?.dirty) confirmingArticle.value = true
  else openArticle()
}

function openArticle() {
  confirmingArticle.value = false
  if (group.value) void router.push(newArticleLink(group.value.id))
}

// 確認を「キャンセル」や Esc で閉じたら、「記事を書く」へ戻す
const articleButton = useTemplateRef<ComponentPublicInstance>('articleButton')
watch(confirmingArticle, async (open) => {
  if (open) return
  await nextTick()
  const active = document.activeElement
  if (active === document.body || active?.closest('.article-confirm')) {
    ;(articleButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
  }
})

watch(
  () => (member.value ? option.value : undefined),
  (target) => (target ? fab.set(`/groups/${target.id}`, target) : fab.clear()),
  { immediate: true },
)
onUnmounted(fab.clear)

function onAction() {
  if (action.value === 'leave') void askToLeave()
  else if (action.value && action.value !== 'settings') void send(action.value)
}

// 「退会する」：取り消しになる申し込みの数を出すので、グループを読み直してから確かめる。
// 返事を待つ間に、あとから始めた読み直しが画面に入ったら、この返事は使わず、確認も開かない
async function askToLeave() {
  if (acting.value) return
  const asked = visit()
  const { number, outdated } = startRead()
  acting.value = true
  checkFailed.value = false
  try {
    const latest = await fetchGroup(asked.id, { verifyUser: true })
    if (asked !== visit()) return
    if (!outdated()) {
      if (latest.myStatus === 'member') {
        renew(latest, number)
        openConfirm(latest)
        return
      }
      change(latest, number) // もうメンバーでないので、確かめずに画面を新しくする
    }
  } catch (failure) {
    if (asked !== visit()) return
    if (!outdated()) {
      if (toApiError(failure).code === 'GROUP_NOT_FOUND') showNotFound()
      else checkFailed.value = true
    }
  }
  acting.value = false
  await focusAction()
}

function openConfirm({ name, applicationsToCancel = 0 }: Group) {
  const lost =
    applicationsToCancel > 0
      ? ` 申し込んでいる${applicationsToCancel}件のイベントは取り消しになります`
      : ''
  leaveMessage.value = `『${name}』を退会しますか？${lost}`
  acting.value = false
  confirmingLeave.value = true
}

async function send(kind: Sendable) {
  if (acting.value) return
  const asked = visit()
  acting.value = true
  try {
    const call = kind === 'join' || kind === 'request' ? joinGroup : leaveGroup
    const after = await call(asked.id)
    if (asked !== visit()) return
    finish(kind, after)
  } catch (failure) {
    if (asked !== visit()) return
    const error = toApiError(failure)
    const unsure = error.status === null || error.status >= 500
    if (error.code === 'GROUP_NOT_FOUND') showNotFound()
    else if (kind === 'leave' && unsure) await checkLeft(asked, error)
    // 参加などの通信の失敗は、もう一度押して害がないので、今の表示のままにする
    else snackbar.show(actionFailureMessage(error))
    if (asked !== visit()) return
  }
  acting.value = false
  confirmingLeave.value = false
  await focusAction()
}

// 参加・申請・取り下げ・退会ができた
function finish(kind: Sendable, after: Group, number?: number) {
  leftByChoice.value = kind === 'leave'
  change(after, number)
  const message = doneMessage(kind, after)
  if (message) snackbar.show(message)
}

// 退会の返事が届かなかった。済んでいることがあるので、1回だけ確かめる（退会は送り直さない）
async function checkLeft(asked: ReturnType<typeof visit>, error: ApiError) {
  const { number, outdated } = startRead()
  try {
    const latest = await fetchGroup(asked.id, { verifyUser: true })
    if (asked !== visit()) return
    if (!outdated()) {
      if (!isMember(latest)) return finish('leave', latest, number)
      renew(latest, number)
    }
  } catch (failure) {
    if (asked !== visit()) return
    if (!outdated()) {
      if (toApiError(failure).code === 'GROUP_NOT_FOUND') return showNotFound()
      // 承認制は、抜けたかもしれない人の画面に中身を残さない
      if (group.value?.joinPolicy === 'approval') forget()
    }
  }
  // あとの読み直しで、もう外れていると分かっていたら、失敗の文は出さない
  if (group.value && isMember(group.value)) snackbar.show(actionFailureMessage(error))
}

// 押したあと、フォーカスの行き先がなくなっていたら、新しいボタンへ移す（ほかの所にあれば動かさない）
const actionButton = useTemplateRef<ComponentPublicInstance>('actionButton')

async function focusAction() {
  await nextTick()
  const active = document.activeElement
  if (active === document.body || active?.closest('.leave-confirm')) {
    ;(actionButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
  }
}

// 確認を「キャンセル」や Esc で閉じたとき
watch(confirmingLeave, (open) => {
  if (!open && !acting.value) void focusAction()
})
</script>

<template>
  <GroupLoadState :state="state" @reload="reload">
    <template v-if="group">
      <section class="head">
        <div class="title">
          <GroupMark :name="group.name" :size="64" />
          <div class="heading">
            <h2 data-test="group-name">{{ group.name }}</h2>
            <GroupPolicy :policy="group.joinPolicy" data-test="group-policy" />
          </div>
        </div>
        <p v-if="group.description" class="description" data-test="group-description">
          {{ group.description }}
        </p>
        <div class="stats">
          <span data-test="group-count">メンバー {{ group.memberCount }}人</span>
          <span class="owner">
            管理者
            <RouterLink :to="`/users/${group.owner.username}`" data-test="group-owner">
              <UserAvatar :icon-url="group.owner.iconUrl" :size="24" />
              {{ group.owner.displayName }}
            </RouterLink>
          </span>
        </div>
        <div v-if="button" class="actions">
          <v-btn
            ref="actionButton"
            :color="button.color"
            :variant="button.variant"
            rounded="pill"
            :to="action === 'settings' ? `/groups/${group.id}/settings` : undefined"
            :loading="acting"
            :disabled="acting"
            data-test="group-action"
            @click="onAction"
          >
            {{ button.label }}
          </v-btn>
        </div>
        <p v-if="checkFailed" role="alert" class="check-failed">読み込みに失敗しました</p>
      </section>

      <!-- 下の「見られない」の出し分けの外に置く（外されたときに、書きかけごと作り直さないように） -->
      <div v-if="showComposer" class="composer" data-test="group-composer">
        <PostForm
          :key="group.id"
          ref="postForm"
          :fixed-group="option"
          @refused="recheckAfterRefusal"
        >
          <template #tools>
            <v-btn
              v-if="member"
              type="button"
              variant="text"
              color="primary"
              data-test="open-group-event"
              :prepend-icon="mdiCalendarPlusOutline"
              @click="composer.openNew({ group: option, kind: 'event' })"
            >
              イベントを開く
            </v-btn>
            <v-btn
              v-if="member"
              ref="articleButton"
              type="button"
              variant="text"
              color="primary"
              data-test="write-group-article"
              :prepend-icon="mdiFileDocumentEditOutline"
              @click="writeArticle"
            >
              記事を書く
            </v-btn>
          </template>
        </PostForm>
      </div>

      <p v-if="locked" class="text-center text-medium-emphasis pa-8" data-test="members-locked">
        このグループの投稿はメンバーだけが見られます
      </p>
      <template v-else>
        <v-tabs :model-value="tab" color="primary" grow @update:model-value="setTab">
          <v-tab id="group-tab-posts" value="posts" aria-controls="group-tabpanel">投稿</v-tab>
          <v-tab id="group-tab-events" value="events" aria-controls="group-tabpanel">
            イベント
          </v-tab>
          <v-tab id="group-tab-members" value="members" aria-controls="group-tabpanel">
            メンバー
          </v-tab>
        </v-tabs>

        <!-- 中身は、選んだタブの1つだけを出す（id は同じ） -->
        <section id="group-tabpanel" role="tabpanel" :aria-labelledby="`group-tab-${tab}`">
          <PostList
            v-if="tab === 'posts'"
            :status="posts.status"
            :items="posts.items"
            empty-text="まだ投稿がありません"
            reload-test-id="reload-group-posts"
            :has-more="posts.hasMore"
            :loading-more="posts.loadingMore"
            :more-failed="posts.moreError !== null"
            :more-refused="refused(posts)"
            hide-group
            @reload="posts.load"
            @more="posts.loadMore"
          />
          <PostList
            v-else-if="tab === 'events'"
            :status="events.status"
            :items="events.items"
            empty-text="まだイベントはありません"
            reload-test-id="reload-group-events"
            :has-more="events.hasMore"
            :loading-more="events.loadingMore"
            :more-failed="events.moreError !== null"
            :more-refused="refused(events)"
            hide-group
            @reload="events.load"
            @more="events.loadMore"
          />
          <GroupMemberList
            v-else
            :status="members.status"
            :items="members.items"
            :has-more="members.hasMore"
            :loading-more="members.loadingMore"
            :more-failed="members.moreError !== null"
            :more-refused="refused(members)"
            @reload="members.load"
            @more="members.loadMore"
          />
        </section>
      </template>
    </template>
  </GroupLoadState>

  <ConfirmDialog
    v-model="confirmingLeave"
    class="leave-confirm"
    :message="leaveMessage"
    confirm-label="退会する"
    danger
    :loading="acting"
    @confirm="send('leave')"
  />
  <ConfirmDialog
    v-model="confirmingArticle"
    class="article-confirm"
    message="編集内容を破棄しますか？"
    confirm-label="破棄する"
    danger
    @confirm="openArticle"
  />
</template>

<style scoped>
.head {
  padding: 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  overflow-wrap: anywhere;
}
.title {
  display: flex;
  align-items: center;
  gap: 12px;
}
.heading {
  min-width: 0;
}
.heading h2 {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.4;
}
.description {
  margin: 12px 0 0;
  white-space: pre-wrap;
}
.stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 18px;
  margin-top: 8px;
  font-size: 0.875rem;
}
.owner {
  min-width: 0;
}
.owner a {
  text-decoration: none;
}
.owner a:hover {
  text-decoration: underline;
}
.actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}
.check-failed {
  margin: 8px 0 0;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
  text-align: right;
}
.composer {
  padding: 12px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  overflow-wrap: anywhere;
}
</style>
