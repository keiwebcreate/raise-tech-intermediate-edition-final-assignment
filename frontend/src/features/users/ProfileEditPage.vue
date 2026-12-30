<script setup lang="ts">
import { computed, onUnmounted, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { useLeaveGuard } from '@/shared/useLeaveGuard'
import { useSingleImage } from '@/shared/useSingleImage'
import {
  BIO_MAX_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
  profileLength,
  validateProfile,
} from './profileValidation'
import UserAvatar from './UserAvatar.vue'
import { fetchProfile, updateProfile, uploadIcon } from './usersApi'

// プロフィールの編集（S-06。profile.md 3.2）
const auth = useAuthStore()
const router = useRouter()
const snackbar = useSnackbarStore()
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: SAVE_FAILED_MESSAGE,
})
// アイコン。iconUrl は見本に出す画像、iconKey は保存で送る値（undefined は「変えない」）
const {
  url: iconUrl,
  key: iconKey,
  error: iconError,
  uploading,
  pick,
  remove,
  reset,
} = useSingleImage({ upload: uploadIcon, onChange: () => delete errors.value.iconKey })
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

const state = ref<'loading' | 'ready' | 'failed'>('loading')
const displayName = ref('')
const bio = ref('')
const nameLength = computed(() => profileLength(displayName.value))
const bioLength = computed(() => profileLength(bio.value))

// 開いたときの内容。変えたまま離れるかを確かめるのに使う
const snapshot = () =>
  JSON.stringify([
    displayName.value,
    bio.value,
    iconKey.value === undefined ? 'same' : iconKey.value,
  ])
let opened = ''
let saved = false
let left = false // 保存している間に画面を離れた
onUnmounted(() => (left = true))

// ログアウト・期限切れ（auth.user がいない）では聞かない
const { confirming, discard } = useLeaveGuard(
  () =>
    state.value === 'ready' &&
    !saved &&
    auth.user !== null &&
    (uploading.value || snapshot() !== opened),
)

async function load() {
  state.value = 'loading'
  try {
    const me = await fetchProfile('me')
    displayName.value = me.displayName
    bio.value = me.bio ?? ''
    reset(me.iconUrl)
    opened = snapshot()
    state.value = 'ready'
  } catch {
    state.value = 'failed'
  }
}
void load()

// 「←」で編集の画面に戻らないように、プロフィールから来たときは戻り、ほかは置きかえて移る
async function goToProfile() {
  const profile = `/users/${auth.user?.username}`
  const { back } = router.options.history.state
  if (typeof back === 'string' && back.split('?')[0]?.toLowerCase() === profile.toLowerCase()) {
    router.back()
  } else {
    await router.replace(profile)
  }
}

function onSubmit() {
  if (uploading.value || saved) return // 保存できたあと、画面が移るまでの間は送らない
  const form = { displayName: displayName.value, bio: bio.value }
  return submit(validateProfile(form), async () => {
    const changed = await updateProfile({
      ...form,
      ...(iconKey.value !== undefined && { iconKey: iconKey.value }),
    })
    saved = true
    auth.updateProfile(changed)
    // 返事を待つ間に別の人になっていたら、何も出さない・動かさない
    if (auth.user?.id !== changed.id) return
    snackbar.show('プロフィールを更新しました')
    if (left) return
    // 「破棄しますか？」を出している間に保存できたら、行こうとした画面へ
    if (confirming.value) return discard()
    await goToProfile()
  })
}
</script>

<template>
  <div>
    <v-skeleton-loader v-if="state === 'loading'" type="list-item-avatar-three-line" />
    <div v-else-if="state === 'failed'" class="text-center pa-8">
      <p role="alert" class="mb-4">読み込みに失敗しました</p>
      <v-btn color="primary" data-test="reload" @click="load">もう一度読み込む</v-btn>
    </div>

    <form v-else ref="form" class="edit" novalidate @submit.prevent="onSubmit">
      <v-alert v-if="message" type="error" variant="tonal" class="mb-4">{{ message }}</v-alert>

      <div class="icon">
        <UserAvatar :icon-url="iconUrl" :size="120" />
        <div class="icon-actions">
          <v-btn
            size="small"
            variant="outlined"
            color="primary"
            data-test="icon-pick"
            :loading="uploading"
            :disabled="uploading || submitting"
            @click="fileInput?.click()"
          >
            {{ iconUrl ? '画像を変える' : '画像を選ぶ' }}
          </v-btn>
          <v-btn
            v-if="iconUrl"
            size="small"
            variant="text"
            data-test="icon-remove"
            :disabled="uploading || submitting"
            @click="remove"
          >
            画像を外す
          </v-btn>
          <input
            ref="fileInput"
            type="file"
            class="d-none"
            accept="image/jpeg,image/png,image/webp"
            aria-label="アイコンの画像"
            @change="pick"
          />
        </div>
        <p v-if="iconError || errors.iconKey" role="alert" class="error" data-test="icon-error">
          {{ iconError || errors.iconKey }}
        </p>
      </div>

      <v-text-field
        v-model="displayName"
        name="displayName"
        label="表示名"
        variant="outlined"
        autocomplete="nickname"
        :readonly="submitting"
        :error-messages="errors.displayName"
        hide-details="auto"
        @keydown.enter="ignoreComposingEnter"
      />
      <p class="count" :class="{ over: nameLength > DISPLAY_NAME_MAX_LENGTH }">
        {{ nameLength }}/{{ DISPLAY_NAME_MAX_LENGTH }}
      </p>
      <v-textarea
        v-model="bio"
        name="bio"
        label="自己紹介"
        variant="outlined"
        rows="3"
        auto-grow
        :readonly="submitting"
        :error-messages="errors.bio"
        hide-details="auto"
      />
      <p class="count" data-test="bio-count" :class="{ over: bioLength > BIO_MAX_LENGTH }">
        {{ bioLength }}/{{ BIO_MAX_LENGTH }}
      </p>

      <v-btn
        type="submit"
        color="primary"
        size="large"
        block
        :loading="submitting"
        :disabled="submitting || uploading"
      >
        保存する
      </v-btn>
    </form>

    <!-- プロフィールが読めなくても退会できるように、読み込み中・失敗のときも出す -->
    <div class="account">
      <RouterLink to="/settings/account" data-test="account-deletion-link">
        アカウントの退会
      </RouterLink>
    </div>

    <ConfirmDialog
      v-model="confirming"
      message="編集内容を破棄しますか？"
      confirm-label="破棄する"
      danger
      @confirm="discard"
    />
  </div>
</template>

<style scoped>
.edit {
  padding: 16px;
}
.icon {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-bottom: 20px;
}
.icon-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px 8px;
}
.error {
  margin: 0;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
  text-align: center;
}
.count {
  margin: 4px 0 12px;
  text-align: right;
  font-size: 0.8125rem;
}
.count.over {
  color: rgb(var(--v-theme-error));
  font-weight: 700;
}
.account {
  margin-top: 16px;
  padding: 16px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.account a {
  display: inline-block;
  min-height: 24px;
  color: rgb(var(--v-theme-error));
  text-decoration: underline;
}
</style>
