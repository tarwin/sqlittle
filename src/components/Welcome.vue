<script setup lang="ts">
import mouse from '../assets/mouse.png'
import { Button, Icon } from '@octans/ui'
import { createDatabase, forgetRecent, openPath, openSample, pickAndOpen, state } from '../lib/store'

function ago(t: number) {
  const s = (Date.now() - t) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  if (s < 86400 * 30) { const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : `${d} days ago` }
  return new Date(t).toLocaleDateString()
}
const home = (p: string) => p.replace(/^\/Users\/[^/]+/, '~')
</script>

<template>
  <div class="Welcome" data-tiny-drag>
    <div class="Card" data-tiny-nodrag>
      <div class="Hero">
        <img :src="mouse" alt="" class="Mouse" />
        <div>
          <h1>SQLittle</h1>
          <p class="subdued">A small, quick SQLite browser and editor.</p>
        </div>
      </div>

      <div class="Actions">
        <button class="Big" :disabled="state.busy" @click="pickAndOpen()">
          <Icon icon="mdi:folder-open-outline" class="BigIcon" />
          <span><strong>Open database…</strong><span class="subdued">.db, .sqlite, .sqlite3 — ⌘O</span></span>
        </button>
        <button class="Big" :disabled="state.busy" @click="createDatabase">
          <Icon icon="mdi:database-plus-outline" class="BigIcon" />
          <span><strong>New database…</strong><span class="subdued">An empty file — ⌘N</span></span>
        </button>
        <button class="Big" :disabled="state.busy" @click="openSample">
          <Icon icon="mdi:music-box-multiple-outline" class="BigIcon" />
          <span><strong>Try the sample</strong><span class="subdued">A music library with 100,000 listens</span></span>
        </button>
      </div>

      <div v-if="state.recents.length" class="Recents">
        <h3>Recent</h3>
        <div v-for="r in state.recents" :key="r.path" class="Recent" @click="openPath(r.path)" :title="r.path">
          <Icon icon="mdi:database-outline" class="RIcon" />
          <div class="RText">
            <strong class="ellipsis">{{ r.name }}</strong>
            <span class="mono subdued ellipsis">{{ home(r.path) }}</span>
          </div>
          <span class="subdued When">{{ ago(r.opened) }}</span>
          <button class="sl-iconbtn Forget" title="Remove from the list" @click.stop="forgetRecent(r.path)"><Icon icon="mdi:close" /></button>
        </div>
      </div>

      <p class="Drop subdued"><Icon icon="mdi:tray-arrow-down" /> Or drop a database file anywhere on this window.</p>
      <div class="Foot">
        <Button size="small" type="plain" icon="mdi:lock-outline" @click="pickAndOpen(true)">Open read-only…</Button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.Welcome {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 20px;
  overflow: auto;
  background:
    radial-gradient(1200px 500px at 50% -10%, color-mix(in srgb, var(--octans-primary) 14%, transparent), transparent),
    var(--octans-surface-app);
}

.Card {
  width: 560px;
  max-width: 100%;
}

.Hero {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-bottom: 26px;
}

.Mouse {
  width: 96px;
  height: 96px;
  border-radius: 22px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.18), 0 0 0 1px var(--octans-border);
}

h1 {
  margin: 0;
  font-size: 34px;
  letter-spacing: -0.02em;
}

.Hero p {
  margin: 4px 0 0;
  font-size: 15px;
}

.Actions {
  display: grid;
  gap: 8px;
}

.Big {
  font: inherit;
  color: var(--octans-text);
  text-align: left;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-box);
  background: var(--octans-surface);
  box-shadow: var(--octans-shadow-sm);
}

.Big:hover:not(:disabled) {
  border-color: var(--octans-primary);
  background: color-mix(in srgb, var(--octans-primary) 6%, var(--octans-surface));
}

.Big > span {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.Big .subdued {
  font-size: 12.5px;
}

.BigIcon {
  font-size: 24px;
  color: var(--octans-text-primary);
}

.Recents {
  margin-top: 26px;
}

h3 {
  margin: 0 0 6px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--octans-text-subdued);
}

.Recent {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border-radius: var(--octans-radius-field);
}

.Recent:hover {
  background: var(--octans-surface-hover);
}

.RIcon {
  color: var(--octans-text-subdued);
  flex: none;
}

.RText {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.RText .mono {
  font-size: 11px;
}

.When {
  font-size: 11.5px;
  white-space: nowrap;
}

.Forget {
  opacity: 0;
}

.Recent:hover .Forget {
  opacity: 1;
}

.Drop {
  margin: 22px 0 0;
  font-size: 12.5px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.Foot {
  margin-top: 6px;
}
</style>
