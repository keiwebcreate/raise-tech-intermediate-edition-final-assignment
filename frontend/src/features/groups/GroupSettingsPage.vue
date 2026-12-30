<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useAuthStore } from '@/features/auth/authStore'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useLeaveGuard } from '@/shared/useLeaveGuard'
import GroupDeleteSection from './GroupDeleteSection.vue'
import GroupEditForm from './GroupEditForm.vue'
import GroupLoadState from './GroupLoadState.vue'
import GroupMemberManager from './GroupMemberManager.vue'
import GroupRequests from './GroupRequests.vue'
import type { Group } from './groupsApi'
import { useRouteGroup } from './useRouteGroup'

// グループの設定（S-13）。「承認待ち」（承認制だけ）・「基本情報」・「メンバー」のタブ
type SettingsTab = 'requests' | 'edit' | 'members'

const LABELS: Record<SettingsTab, string> = {
  requests: '承認待ち',
  edit: '基本情報',
  members: 'メンバー',
}

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const { group, state, visit, reload, showNotFound } = useRouteGroup({
  routeName: 'group-settings',
  clear() {}, // 中身の部品は、グループが替わると作り直されるので、片づけるものはない
  // 管理者でなければ、何も出さない（守るのはサーバーの 404。これは見た目だけ）
  loaded(found) {
    if (found.myStatus !== 'owner') showNotFound()
  },
})

const tabs = computed<SettingsTab[]>(() =>
  group.value?.joinPolicy === 'approval' ? ['requests', 'edit', 'members'] : ['edit', 'members'],
)
// URL の tab がない・知らない値・今は出ないタブなら、いちばん左
const tab = computed<SettingsTab>(
  () => tabs.value.find((name) => name === route.query.tab) ?? tabs.value[0]!,
)

function setTab(value: unknown) {
  void router.replace({ path: route.path, query: { tab: value as SettingsTab } })
}

// 開いているタブを URL に書いておく（参加方法を変えて保存しても、勝手に替わらないように）。
// ほかの画面へ移る途中や、前のグループのままの間は、URL に触らない
watch([group, () => route.query.tab], () => {
  if (route.name !== 'group-settings' || group.value?.id !== Number(route.params.id)) return
  if (route.query.tab !== tab.value) setTab(tab.value)
})

const editForm = useTemplateRef<InstanceType<typeof GroupEditForm>>('editForm')
const deleteSection = useTemplateRef<InstanceType<typeof GroupDeleteSection>>('deleteSection')
let deleted = false // グループを削除できた

// 書きかけのまま、ほかの画面へ移るときに確かめる。
// ログアウト・期限切れ（auth.user がいない）と、グループが見つからないとき・削除できたあとは聞かない
const { confirming, discard } = useLeaveGuard(
  () => !deleted && state.value === 'ready' && auth.user !== null && editForm.value?.dirty === true,
)

// 「破棄しますか？」を出している間に保存できた・削除できた・グループがなくなったら、行こうとした画面へ
function proceed() {
  if (confirming.value) discard()
}
watch(state, (value) => value === 'notFound' && proceed())

function onSaved(saved: Group) {
  group.value = saved
  proceed()
}

function onDeleted() {
  deleted = true
  if (confirming.value) return proceed()
  // 置きかえて移る（「戻る」で、消えたグループの設定に来ないように）
  void router.replace({ path: '/groups', query: { tab: 'joined' } })
}
</script>

<template>
  <GroupLoadState :state="state" @reload="reload">
    <template v-if="group">
      <v-tabs :model-value="tab" color="primary" grow @update:model-value="setTab">
        <v-tab
          v-for="name in tabs"
          :id="`group-settings-tab-${name}`"
          :key="name"
          :value="name"
          :aria-controls="`group-settings-panel-${name}`"
        >
          {{ LABELS[name] }}
        </v-tab>
      </v-tabs>

      <section
        v-if="tabs.includes('requests')"
        v-show="tab === 'requests'"
        id="group-settings-panel-requests"
        role="tabpanel"
        aria-labelledby="group-settings-tab-requests"
      >
        <GroupRequests
          :key="group.id"
          :active="tab === 'requests'"
          :visit="visit"
          :show-not-found="showNotFound"
        />
      </section>

      <!-- 書きかけと送っている状態が残るように、ほかのタブでは隠すだけ -->
      <section
        v-show="tab === 'edit'"
        id="group-settings-panel-edit"
        role="tabpanel"
        aria-labelledby="group-settings-tab-edit"
      >
        <GroupEditForm
          :key="group.id"
          ref="editForm"
          :group="group"
          :active="tab === 'edit'"
          :blocked="deleteSection?.deleting"
          :visit="visit"
          :show-not-found="showNotFound"
          @saved="onSaved"
        />
        <GroupDeleteSection
          :key="group.id"
          ref="deleteSection"
          :group="group"
          :active="tab === 'edit'"
          :blocked="editForm?.submitting"
          :visit="visit"
          :show-not-found="showNotFound"
          @deleted="onDeleted"
        />
      </section>

      <!-- 別のタブにいる間の返事も伝えられるように、載せたままにする -->
      <section
        v-show="tab === 'members'"
        id="group-settings-panel-members"
        role="tabpanel"
        aria-labelledby="group-settings-tab-members"
      >
        <GroupMemberManager
          :key="group.id"
          :active="tab === 'members'"
          :visit="visit"
          :show-not-found="showNotFound"
        />
      </section>
    </template>
  </GroupLoadState>

  <ConfirmDialog
    v-model="confirming"
    message="編集内容を破棄しますか？"
    confirm-label="破棄する"
    danger
    @confirm="discard"
  />
</template>
