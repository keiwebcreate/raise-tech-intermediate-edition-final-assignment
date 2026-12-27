import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { toApiError, type ApiError } from '@/shared/api/errors'
import { SAVE_FAILED_MESSAGE } from '@/shared/messages'
import { fetchGroup, type Group } from './groupsApi'

type Options = {
  routeName: 'group' | 'group-settings'
  clear: () => void // 前のグループの一覧や、送っている印を片づける
  loaded: (group: Group) => void // グループが読めた
}

// 押したことが失敗したときに、画面の下に出す文言
export function actionFailureMessage(error: ApiError): string {
  return (error.status ?? 0) >= 500 ? SAVE_FAILED_MESSAGE : error.message
}

// グループのページと設定で同じ動き：URL の id のグループを読む。
// visit() は「今の表示」の印。返事のあとで変わっていたら、ほかのグループか画面へ移ったか、
// グループが見つからなくなっているので、返事を使わない
export function useRouteGroup({ routeName, clear, loaded }: Options) {
  const route = useRoute()
  // ほかの画面へ移る途中は null
  const groupId = computed(() => (route.name === routeName ? Number(route.params.id) : null))

  const group = shallowRef<Group | null>(null)
  const state = ref<'loading' | 'ready' | 'notFound' | 'failed'>('loading')
  let currentVisit = { id: 0 }

  async function open(id: number) {
    const visit = { id }
    currentVisit = visit
    clear()
    group.value = null
    state.value = 'loading'
    try {
      const found = await fetchGroup(id)
      if (visit !== currentVisit) return
      group.value = found
      state.value = 'ready'
      loaded(found)
    } catch (failure) {
      if (visit !== currentVisit) return
      state.value = toApiError(failure).code === 'GROUP_NOT_FOUND' ? 'notFound' : 'failed'
    }
  }

  // 消えた・見てはいけないグループは、中身を残さない
  function showNotFound() {
    currentVisit = { id: currentVisit.id }
    clear()
    group.value = null
    state.value = 'notFound'
  }

  watch(
    groupId,
    (id) => {
      if (id !== null) void open(id)
    },
    { immediate: true },
  )
  onUnmounted(() => (currentVisit = { id: 0 }))

  return {
    group,
    state,
    visit: () => currentVisit,
    reload: () => void open(currentVisit.id),
    showNotFound,
  }
}
