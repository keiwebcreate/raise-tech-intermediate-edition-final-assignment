<script setup lang="ts">
import { mdiAccountCircle } from '@mdi/js'
import { ref, watch } from 'vue'

// 人の丸いアイコン（screen-design.md 3.3）。画像がないときと、読めなかったときは初期のアイコン。
// 名前はいつも横に出るので、画像には読み上げの名前を付けない
const props = defineProps<{ iconUrl: string | null; size: number }>()

// URL は期限付き（1時間）なので、開いたままの画面では読めなくなる。新しい URL が来たら、もう一度試す
const broken = ref(false)
watch(
  () => props.iconUrl,
  () => (broken.value = false),
)
</script>

<template>
  <v-avatar :size="size">
    <v-img v-if="iconUrl && !broken" :src="iconUrl" alt="" cover @error="broken = true" />
    <v-icon v-else :icon="mdiAccountCircle" :size="size" />
  </v-avatar>
</template>
