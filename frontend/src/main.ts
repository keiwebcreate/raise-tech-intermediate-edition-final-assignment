import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import { createAppVuetify } from './plugins/vuetify'
import router from './router'

const app = createApp(App)

app.use(createPinia()) // 状態の管理
app.use(router) // 画面の切り替え
app.use(createAppVuetify()) // 部品集

app.mount('#app')
