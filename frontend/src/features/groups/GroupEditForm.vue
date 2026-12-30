<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, type ComponentPublicInstance } from 'vue'

import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { ignoreComposingEnter, useForm } from '@/shared/form/useForm'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { groupFields, toGroupPatch, validateGroup } from './groupForm'
import GroupFormFields from './GroupFormFields.vue'
import { updateGroup, type Group, type JoinPolicy } from './groupsApi'
import { actionFailureMessage } from './useRouteGroup'

// グループの設定の「基本情報」：名前・説明・参加方法を変える。
// グループが替わるときは作り直す。visit と showNotFound は useRouteGroup のもの
const props = defineProps<{
  group: Group // 保存してある今のグループ
  active: boolean // このタブを開いている
  blocked?: boolean // ほかの操作を送っているので、保存できない
  visit: () => { id: number }
  showNotFound: () => void
}>()
const emit = defineEmits<{ saved: [group: Group] }>()

const CONFIRM_MESSAGES: Record<JoinPolicy, string> = {
  approval:
    '参加方法を「承認制」に変えますか？ これまでの投稿もメンバーだけが見られるようになります。リポストは消え、メンバーでない人のイベントの申し込みは取り消しになり、本人に通知します',
  open: '参加方法を「誰でも入れる」に変えますか？ これまでの投稿も、ログインしている全員が見られるようになります。承認待ちの人は、全員メンバーになります',
}

const snackbar = useSnackbarStore()
const { errors, message, submitting, submit } = useForm({
  serverErrorMessage: SAVE_FAILED_MESSAGE,
})

const fields = ref(groupFields(props.group))
const patch = computed(() => toGroupPatch(props.group, fields.value))
const dirty = computed(() => Object.keys(patch.value).length > 0)
const locked = computed(() => submitting.value || props.blocked === true)

const confirming = ref(false)
const confirmMessage = ref('') // 閉じる途中で変わらないように持つ

function onSubmit() {
  if (locked.value || confirming.value || !dirty.value) return
  const invalid = validateGroup(fields.value)
  const { joinPolicy } = patch.value
  // 誤りがあれば、確認は出さずに理由を出す
  if (!joinPolicy || Object.keys(invalid).length > 0) return save(invalid)
  errors.value = {}
  message.value = ''
  confirmMessage.value = CONFIRM_MESSAGES[joinPolicy]
  confirming.value = true
}

function onConfirm() {
  if (!confirming.value) return
  confirming.value = false // 422 の欄へ移れるように、先に閉じる
  void save({})
}

const saveButton = useTemplateRef<ComponentPublicInstance>('saveButton')

// 「キャンセル」や Esc で閉じたら、何も送らずに「保存する」へ戻る
async function onConfirmToggle(open: boolean) {
  confirming.value = open
  if (open) return
  await nextTick()
  ;(saveButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
}

function save(invalid: Record<string, string>) {
  const asked = props.visit()
  return submit(invalid, async () => {
    try {
      const saved = await updateGroup(asked.id, patch.value)
      if (asked !== props.visit()) return
      fields.value = groupFields(saved)
      snackbar.show('保存しました')
      emit('saved', saved)
    } catch (failure) {
      if (asked !== props.visit()) return
      const error = toApiError(failure)
      if (error.code === 'GROUP_NOT_FOUND') return props.showNotFound()
      // ほかのタブにいると欄の下や上の文が見えないので、画面の下にも出す
      if (!props.active) snackbar.show(actionFailureMessage(error))
      throw failure
    }
  })
}

defineExpose({ dirty, submitting })
</script>

<template>
  <form
    ref="form"
    class="edit"
    novalidate
    @submit.prevent="onSubmit"
    @keydown.enter="ignoreComposingEnter"
  >
    <v-alert v-if="message" type="error" variant="tonal" class="mb-4">{{ message }}</v-alert>
    <GroupFormFields v-model="fields" :errors="errors" :locked="locked" />
    <v-btn
      ref="saveButton"
      type="submit"
      color="primary"
      size="large"
      block
      data-test="save-group"
      :loading="submitting"
      :disabled="!dirty || locked"
    >
      保存する
    </v-btn>
  </form>

  <ConfirmDialog
    :model-value="confirming"
    :message="confirmMessage"
    confirm-label="変更する"
    danger
    @update:model-value="onConfirmToggle"
    @confirm="onConfirm"
  />
</template>

<style scoped>
.edit {
  padding: 16px;
}
</style>
