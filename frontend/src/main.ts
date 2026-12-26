import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import { installAuthGuard } from './features/auth/guard'
import { createAppVuetify } from './plugins/vuetify'
import router from './router'
import './styles/base.css' // Vuetify の見た目より後に読む

const app = createApp(App)
const pinia = createPinia() // 状態の管理

app.use(pinia)
installAuthGuard(router, pinia) // ログインしていない人は、ログイン画面へ（画面の切り替えより先に入れる）
app.use(router) // 画面の切り替え
app.use(createAppVuetify()) // 部品集

app.mount('#app')
