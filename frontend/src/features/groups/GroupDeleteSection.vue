<script setup lang="ts">
import { nextTick, ref, useTemplateRef, type ComponentPublicInstance } from 'vue'

import { toApiError } from '@/shared/api/errors'
import ConfirmDialog from '@/shared/ConfirmDialog.vue'
import { useSnackbarStore } from '@/shared/snackbarStore'
import { deleteGroup, type Group } from './groupsApi'
import { actionFailureMessage } from './useRouteGroup'

// グループの設定の「基本情報」のいちばん下：グループの削除。
// グループが替わるときは作り直す。visit と showNotFound は useRouteGroup のもの
const props = defineProps<{
  group: Group // 保存してある今のグループ
  active: boolean // このタブを開いている
  blocked?: boolean // ほかの操作を送っているので、削除できない
  visit: () => { id: number }
  showNotFound: () => void
}>()
const emit = defineEmits<{ deleted: [] }>()

const snackbar = useSnackbarStore()

const confirming = ref(false)
const confirmMessage = ref('') // 閉じる途中で変わらないように持つ
const deleting = ref(false) // 削除できたあとも true のまま（移る前に、もう一度押せないように）

function ask() {
  if (deleting.value || props.blocked) return
  confirmMessage.value = `『${props.group.name}』を削除しますか？ 中の投稿とイベントもすべて消えます。元には戻せません。メンバーと、イベントに申し込んでいる人に通知します`
  confirming.value = true
}

const deleteButton = useTemplateRef<ComponentPublicInstance>('deleteButton')

// 確認を閉じたあと、フォーカスの行き先がなくなっていたら戻す（ほかの所にあれば動かさない）
async function closeConfirm() {
  confirming.value = false
  await nextTick()
  const active = document.activeElement
  if (!props.active) return
  if (active !== document.body && !active?.closest('.delete-confirm')) return
  ;(deleteButton.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true })
}

async function remove() {
  if (!confirming.value || deleting.value || props.blocked) return
  const asked = props.visit()
  deleting.value = true
  try {
    await deleteGroup(asked.id)
    if (asked !== props.visit()) return
    confirming.value = false
    snackbar.show('グループを削除しました')
    emit('deleted')
  } catch (failure) {
    if (asked !== props.visit()) return
    const error = toApiError(failure)
    if (error.code === 'GROUP_NOT_FOUND') return props.showNotFound()
    snackbar.show(actionFailureMessage(error))
    deleting.value = false
    await closeConfirm()
  }
}

defineExpose({ deleting })
</script>

<template>
  <section class="delete" aria-labelledby="group-delete">
    <h2 id="group-delete">グループの削除</h2>
    <v-btn
      ref="deleteButton"
      variant="outlined"
      color="error"
      data-test="delete-group"
      :disabled="deleting || blocked"
      @click="ask"
    >
      グループを削除する
    </v-btn>
  </section>

  <ConfirmDialog
    :model-value="confirming"
    class="delete-confirm"
    :message="confirmMessage"
    confirm-label="削除する"
    danger
    :loading="deleting"
    @update:model-value="closeConfirm"
    @confirm="remove"
  />
</template>

<style scoped>
.delete {
  margin-top: 16px;
  padding: 16px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.delete h2 {
  margin: 0 0 12px;
  font-size: 1rem;
}
</style>
