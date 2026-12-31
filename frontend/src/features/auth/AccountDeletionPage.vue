<script setup lang="ts">
import { nextTick, ref, useTemplateRef, type ComponentPublicInstance } from 'vue'
import { useRouter } from 'vue-router'

import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { formatEventPeriod, formatEventStart } from '@/shared/date'
import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import { reloadPage } from '@/shared/reload'
import { fetchWithdrawalPreview, type AccountDeletionPreview } from './authApi'
import { useAuthStore } from './authStore'

// 退会（S-16。authentication.md 4.5）
const WRONG_PASSWORD = 'パスワードが正しくありません'
const FAILED_MESSAGE = '退会に失敗しました。時間をおいて再度お試しください'
const UNREACHED_MESSAGE =
  '通信に失敗しました。すでに退会できている場合があります。ページを読み込み直して、ログイン画面が出たら退会できています'

const auth = useAuthStore()
const router = useRouter()
const { errors, message, submitting, submit } = useForm({ serverErrorMessage: FAILED_MESSAGE })

const state = ref<'loading' | 'ready' | 'failed'>('loading')
const preview = ref<AccountDeletionPreview>({ groups: [], hostedEvents: [], applications: [] })
const loadError = ref('')
const password = ref('')
const confirming = ref(false)
const unreached = ref(false) // 返事が届かなかった。「ページを読み込み直す」を出す

const withdrawButton = useTemplateRef<ComponentPublicInstance>('withdrawButton')
const reloadButton = useTemplateRef<ComponentPublicInstance>('reloadButton')

const counted = (title: string, items: unknown[]) =>
  items.length > 0 ? `${title}（${items.length}件）` : title

const participants = (participantCount: number, waitingCount: number) =>
  waitingCount > 0
    ? `参加 ${participantCount}人・キャンセル待ち ${waitingCount}人`
    : `参加 ${participantCount}人`

async function load() {
  state.value = 'loading'
  try {
    preview.value = await fetchWithdrawalPreview()
    state.value = 'ready'
  } catch (failure) {
    const error = toApiError(failure)
    loadError.value = error.code === 'USER_CHANGED' ? error.message : '読み込みに失敗しました'
    state.value = 'failed'
  }
}
// ログインしている人がいないのは、退会のあとに画面が作り直されたとき。何も読まない
if (auth.user) void load()

function onSubmit() {
  if (submitting.value) return
  if (password.value === '') {
    unreached.value = false
    return submit({ password: WRONG_PASSWORD }, async () => {})
  }
  confirming.value = true
}

function closeAndClear() {
  confirming.value = false
  password.value = ''
}

async function send() {
  try {
    await auth.withdraw(password.value)
  } catch (failure) {
    const error = toApiError(failure)
    if (error.status === 401) {
      closeAndClear()
      await router.replace({ path: '/login', query: { redirect: '/settings/account' } })
      return
    }
    // 返事がない・中継の 502 などは、退会できたかどうかが分からない。送り直さず、確かめてもらう
    const serverUnknown = error.status !== null && error.status >= 500 && error.code === 'UNKNOWN'
    if (error.status === null || serverUnknown) {
      closeAndClear()
      message.value = UNREACHED_MESSAGE
      unreached.value = true
      return
    }
    throw error
  }
  // ここでは user が空で、もとの画面は外れている。それでも必ず移る
  await router.replace('/login')
}

async function withdraw() {
  if (!confirming.value || submitting.value) return
  unreached.value = false
  await submit({}, send, closeAndClear)
  // 送っている間はボタンが押せないので、戻ってから移る（欄の誤りのときは useForm が欄へ移る）
  await nextTick()
  const target = unreached.value ? reloadButton.value : message.value ? withdrawButton.value : null
  ;(target?.$el as HTMLElement | undefined)?.focus()
}

// 確認を閉じたあと、フォーカスの行き先がなくなっていたら戻す（ほかの所にあれば動かさない）
async function closeConfirm() {
  if (submitting.value) return
  confirming.value = false
  await nextTick()
  const active = document.activeElement
  if (active !== document.body && !active?.closest('.withdraw-confirm')) return
  ;(withdrawButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
}

function goToSettings() {
  const { back } = router.options.history.state
  if (typeof back === 'string' && back.split('?')[0] === '/settings/profile') {
    router.back()
  } else {
    void router.replace('/settings/profile')
  }
}
</script>

<template>
  <div v-if="auth.user">
    <v-skeleton-loader
      v-if="state === 'loading'"
      type="list-item-two-line@4"
      aria-label="読み込み中"
    />
    <div v-else-if="state === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">{{ loadError }}</p>
      <v-btn color="primary" data-test="reload-preview" @click="load">もう一度読み込む</v-btn>
    </div>

    <div v-else class="deletion">
      <p>退会すると、次のことが起きます。元には戻せません。</p>

      <section data-test="deleted-data">
        <h2>消えるもの</h2>
        <p>
          投稿・コメント（付いた返信も）・いいね・リポスト・本棚・フォロー・フォロワー・通知・アイコンと投稿の画像・動画
        </p>
      </section>

      <section data-test="deleted-groups">
        <h2>{{ counted('消えるグループ', preview.groups) }}</h2>
        <template v-if="preview.groups.length > 0">
          <p>
            グループの中の投稿とイベントも、すべて消えます。メンバーと、イベントに申し込んでいる人に通知します。
          </p>
          <ul>
            <!-- 見本のとおり、名前と人数は1行（間は全角の空白）。長ければ折り返す -->
            <li v-for="group in preview.groups" :key="group.id">
              {{ group.name }}{{ '　' }}メンバー {{ group.memberCount }}人
            </li>
          </ul>
        </template>
        <p v-else>ありません</p>
      </section>

      <section data-test="canceled-events">
        <h2>{{ counted('中止になるイベント', preview.hostedEvents) }}</h2>
        <template v-if="preview.hostedEvents.length > 0">
          <p>申し込んでいる人に通知します。</p>
          <ul>
            <li v-for="event in preview.hostedEvents" :key="event.postId">
              <span class="name">{{ event.title }}</span>
              <span class="detail">{{ formatEventPeriod(event.startsAt, event.endsAt) }}</span>
              <span class="detail">
                {{ participants(event.participantCount, event.waitingCount) }}
              </span>
            </li>
          </ul>
        </template>
        <p v-else>ありません</p>
      </section>

      <section data-test="canceled-applications">
        <h2>{{ counted('取り消しになる申し込み', preview.applications) }}</h2>
        <ul v-if="preview.applications.length > 0">
          <li v-for="application in preview.applications" :key="application.postId">
            <span class="name">{{ application.title }}</span>
            <span class="detail">{{ formatEventStart(application.startsAt) }}</span>
            <span class="detail">
              {{ application.myRole === 'participating' ? '参加予定' : 'キャンセル待ち' }}
            </span>
          </li>
        </ul>
        <p v-else>ありません</p>
      </section>

      <form ref="form" novalidate @submit.prevent="onSubmit" @keydown.enter="ignoreComposingEnter">
        <v-alert v-if="message" type="error" variant="tonal" class="mb-4">
          {{ message }}
          <div v-if="unreached" class="mt-3">
            <v-btn
              ref="reloadButton"
              variant="outlined"
              data-test="reload-page"
              @click="reloadPage"
            >
              ページを読み込み直す
            </v-btn>
          </div>
        </v-alert>
        <!-- 別のタブで人が替わっていても、だれを退会させるのかが分かるように -->
        <p class="account-name mb-3" data-test="account-name">
          @{{ auth.user.username }} のアカウントを退会します
        </p>
        <v-text-field
          v-model="password"
          label="パスワード"
          name="password"
          type="password"
          variant="outlined"
          autocomplete="current-password"
          :readonly="submitting"
          :error-messages="errors.password"
          class="mb-2"
        />
        <v-btn
          ref="withdrawButton"
          type="submit"
          color="error"
          size="large"
          block
          data-test="withdraw"
          :loading="submitting"
          :disabled="submitting"
        >
          退会する
        </v-btn>
        <v-btn
          variant="text"
          size="large"
          block
          class="mt-2"
          data-test="back-to-settings"
          @click="goToSettings"
        >
          キャンセル
        </v-btn>
      </form>
    </div>

    <ConfirmDialog
      :model-value="confirming"
      class="withdraw-confirm"
      message="本当に退会しますか？ 元には戻せません"
      confirm-label="退会する"
      danger
      :loading="submitting"
      @update:model-value="closeConfirm"
      @confirm="withdraw"
    />
  </div>
</template>

<style scoped>
.deletion {
  padding: 16px;
}
section {
  margin-top: 20px;
}
h2 {
  margin: 0 0 8px;
  font-size: 1rem;
}
ul {
  margin: 8px 0 0;
  padding-left: 20px;
}
li {
  margin-bottom: 8px;
  overflow-wrap: anywhere;
}
.account-name {
  overflow-wrap: anywhere;
}
.name,
.detail {
  display: block;
}
.detail {
  font-size: 0.875rem;
}
form {
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
