import { createApp } from 'vue'
import { applyCustomTheme, createTheme } from '@octans/ui'
import '@octans/ui/style.css'
import '@octans/ui/reset.css'
import './octansIcons'
import './style.css'
import App from './App.vue'

// The pink of the mouse's ears, on warm greys.
const theme = createTheme({ name: 'SQLittle', primary: '#c0645a', radius: 'medium' })
theme.tokens['text-on-primary'] = '#ffffff'
applyCustomTheme(theme)

createApp(App).mount('#app')
