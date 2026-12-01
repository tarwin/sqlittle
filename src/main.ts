import { createApp } from 'vue'
import { applyCustomTheme, createTheme } from '@octans/ui'
import '@octans/ui/style.css'
import '@octans/ui/reset.css'
import './octansIcons'
import './style.css'
import App from './App.vue'
import { runTour, tourDir, useMemoryStore } from './lib/tour'

// The pink of the mouse's ears, on warm greys.
const theme = createTheme({ name: 'SQLittle', primary: '#c0645a', radius: 'medium' })
theme.tokens['text-on-primary'] = '#ffffff'
applyCustomTheme(theme)

// The screenshot tour (scripts/screenshots.sh) runs on an in-memory store.
const tour = await tourDir()
if (tour) {
  const ago = (h: number) => Date.now() - h * 3600_000
  useMemoryStore({
    recents: [
      { path: '/Users/me/Projects/shop/data/shop.db', name: 'shop.db', opened: ago(2) },
      { path: '/Users/me/Library/Messages/chat.db', name: 'chat.db', opened: ago(26) },
      { path: '/Users/me/Projects/notes/notes.sqlite', name: 'notes.sqlite', opened: ago(24 * 4) },
    ],
  })
}

createApp(App).mount('#app')
if (tour) void runTour(tour)
