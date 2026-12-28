<script setup lang="ts">
import { mdiLockOutline } from '@mdi/js'
import { computed, ref, shallowRef, watch } from 'vue'

import { fetchPostableGroups, type GroupOption } from '@/features/groups/groupsApi'

// 投稿の「出す場所」（post.md 3章）。null は自分のタイムライン。
// 参加中のグループは、出すたびに読む（ためておかない）
const props = defineProps<{ modelValue: GroupOption | null; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [place: GroupOption | null] }>()

const OUTSIDE = 0 // グループの id は 1 から
const status = ref<'loading' | 'ready' | 'failed'>('loading')
const groups = shallowRef<GroupOption[]>([]) // 読めているときだけ入る

// 選んでいたグループが使えなくなって、自分のタイムラインに戻したときの文。
// 黙って全員に公開しないように出し続け、グループを選び直すか、投稿できたら消す
const dropped = ref('')
const DROPPED = '「自分のタイムライン」に戻しました。ログインしている人全員が見られます'

let asked = 0 // 何回目の読み込みか
let loaded = false // 1回でも読めたか

// reloading は、外から reload() で読み直すとき。そうでないとき（はじめから入っていた
// グループが使えなかったとき）は、理由の文を足す
async function load(reloading: boolean) {
  asked += 1
  const current = asked
  status.value = 'loading'
  groups.value = []
  let found: GroupOption[]
  try {
    found = await fetchPostableGroups()
  } catch {
    if (current === asked) status.value = 'failed'
    return
  }
  if (current !== asked) return

  groups.value = found
  status.value = 'ready'
  const selected = props.modelValue
  if (selected) {
    // 名前や参加方法が変わっていることがあるので、新しく届いたものに入れ替える
    const fresh = found.find((group) => group.id === selected.id)
    if (!fresh) {
      dropped.value = reloading || loaded ? DROPPED : `このグループには投稿できません。${DROPPED}`
    }
    emit('update:modelValue', fresh ?? null)
  }
  loaded = true
}

void load(false)

watch(
  () => props.modelValue,
  (place) => {
    if (place) dropped.value = ''
  },
)

defineExpose({
  reload: () => load(true), // 失敗しても投げない
  clearDropped: () => {
    dropped.value = ''
  },
})

// 一覧にまだない（読み込み中・失敗の）選んでいるグループも、選択肢に入れる
const items = computed(() => {
  const selected = props.modelValue
  const missing = selected && !groups.value.some((group) => group.id === selected.id)
  const places = missing ? [...groups.value, selected] : groups.value
  return [
    { id: OUTSIDE, name: '自分のタイムライン', title: '自分のタイムライン', approval: false },
    ...places.map(({ id, name, joinPolicy }) => {
      const approval = joinPolicy === 'approval'
      // title は欄の値として読み上げられる
      return { id, name, title: approval ? `${name}（承認制）` : name, approval }
    }),
  ]
})

function select(id: number) {
  const place = [...groups.value, props.modelValue].find((group) => group?.id === id)
  emit('update:modelValue', place ?? null)
}

const hint = computed(() => {
  if (!props.modelValue) return ''
  return props.modelValue.joinPolicy === 'approval'
    ? 'このグループのメンバーだけが見られます'
    : 'ログインしている人全員が見られます'
})

// 参加中のグループがない人には出さない。ただし、戻したことが分かるように、そのときは残す
const visible = computed(
  () => props.modelValue !== null || dropped.value !== '' || groups.value.length > 0,
)
</script>

<template>
  <div class="place">
    <v-select
      v-if="visible"
      label="出す場所"
      variant="outlined"
      color="primary"
      density="comfortable"
      :items="items"
      item-value="id"
      :model-value="modelValue?.id ?? OUTSIDE"
      :disabled="disabled"
      :hint="hint"
      persistent-hint
      hide-details="auto"
      class="select"
      @update:model-value="select"
    >
      <template #item="{ item, props: itemProps }">
        <v-list-item v-bind="itemProps" role="option">
          <template #title>
            <span class="name">
              <span class="text">{{ item.name }}</span>
              <template v-if="item.approval">
                <v-icon :icon="mdiLockOutline" size="16" />
                <span class="d-sr-only">（承認制）</span>
              </template>
            </span>
          </template>
        </v-list-item>
      </template>
      <template #selection="{ item }">
        <span class="name">
          <span class="text">{{ item.name }}</span>
          <template v-if="item.approval">
            <v-icon :icon="mdiLockOutline" size="16" />
            <span class="d-sr-only">（承認制）</span>
          </template>
        </span>
      </template>
    </v-select>
    <!-- 読み上げに気づいてもらえるように、枠は先に置いておく -->
    <p
      role="status"
      :class="['dropped', { shown: dropped }]"
      :data-test="dropped ? 'place-dropped' : undefined"
    >
      {{ dropped }}
    </p>
    <div v-if="status === 'failed'" class="failed">
      <span role="alert">グループを読み込めませんでした</span>
      <v-btn
        variant="text"
        color="primary"
        size="small"
        data-test="reload-places"
        :disabled="disabled"
        @click="load(false)"
      >
        もう一度読み込む
      </v-btn>
    </div>
  </div>
</template>

<style scoped>
.select {
  margin: 4px 0 8px;
}
/* 長い名前は「…」で切る。鍵のマークは残す */
.name {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dropped {
  margin: 0;
  color: rgb(var(--v-theme-error));
  font-size: 0.8125rem;
}
.dropped.shown {
  margin: 0 0 8px;
}
.failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin: 0 0 4px;
  font-size: 0.8125rem;
}
</style>
