import { computed } from 'vue'
import { useDisplay } from 'vuetify'

// 幅の区切りは screen-design.md 3.1（Vuetify の区切りとは数字が違う）
export function useScreenWidth() {
  const { width } = useDisplay()
  const isMobile = computed(() => width.value < 768)
  const isDesktop = computed(() => width.value >= 1024)
  return { isMobile, isDesktop }
}
