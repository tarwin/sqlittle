<script setup lang="ts">
import mouse from '../assets/mouse.png'
// The database itself: file and page statistics, the settings worth
// changing (journal mode, foreign keys, user_version …), and maintenance.
import { computed, onMounted, ref } from 'vue'
import { Badge, Button, Icon, Select, TextField, ToggleSwitch, toast } from '@octans/ui'
import type { CellValue, DbInfo } from '../shared/types'
import { api, errText } from '../lib/api'
import { dataChanged, refreshSchema, state, tables } from '../lib/store'
import { display, fmtBytes, fmtMs } from '../lib/values'

const info = ref<DbInfo | null>(null)
const busy = ref<string | null>(null)
const check = ref<{ op: string; ok: boolean; columns: string[]; rows: CellValue[][]; ms: number } | null>(null)
const userVersion = ref('')
const showOptions = ref(false)

async function load() {
  try {
    info.value = await api.info()
    userVersion.value = String(info.value.userVersion)
  } catch (e) {
    toast({ title: 'Couldn’t read database info', content: errText(e), tone: 'error' })
  }
}
onMounted(load)

const ro = computed(() => !!state.db?.readOnly)
const freePct = computed(() => (info.value && info.value.pageCount ? Math.round((info.value.freelistCount / info.value.pageCount) * 100) : 0))
const counts = computed(() => {
  const objs = state.db?.schema.objects ?? []
  return {
    tables: tables.value.filter((t) => t.type !== 'view').length,
    views: tables.value.filter((t) => t.type === 'view').length,
    indexes: objs.filter((o) => o.type === 'index').length,
    triggers: objs.filter((o) => o.type === 'trigger').length,
    rows: Object.values(state.counts).reduce<number>((s, n) => s + (n ?? 0), 0),
  }
})

async function setPragma(name: string, value: string) {
  try {
    info.value = await api.setPragma(name, value)
    userVersion.value = String(info.value.userVersion)
    toast({ title: `${name} = ${value}`, tone: 'success', duration: 1800 })
  } catch (e) {
    toast({ title: `Couldn’t set ${name}`, content: errText(e), tone: 'error' })
  }
}

const OPS: { op: string; label: string; icon: string; help: string; writes?: boolean }[] = [
  { op: 'integrity_check', label: 'Integrity check', icon: 'mdi:shield-check-outline', help: 'Reads every page and index looking for corruption.' },
  { op: 'quick_check', label: 'Quick check', icon: 'mdi:shield-outline', help: 'Like the integrity check, without comparing indexes to tables.' },
  { op: 'foreign_key_check', label: 'Foreign key check', icon: 'mdi:link-variant', help: 'Rows whose foreign key points at nothing.' },
  { op: 'vacuum', label: 'Vacuum', icon: 'mdi:broom', help: 'Rebuilds the file, reclaiming free pages.', writes: true },
  { op: 'analyze', label: 'Analyze', icon: 'mdi:chart-bell-curve', help: 'Gathers statistics the query planner uses.', writes: true },
  { op: 'optimize', label: 'Optimize', icon: 'mdi:rocket-launch-outline', help: 'PRAGMA optimize — re-analyzes what needs it.', writes: true },
  { op: 'reindex', label: 'Reindex', icon: 'mdi:format-list-numbered', help: 'Rebuilds every index.', writes: true },
  { op: 'checkpoint', label: 'WAL checkpoint', icon: 'mdi:content-save-move-outline', help: 'Copies the write-ahead log into the database and truncates it.' },
]

async function runOp(op: string) {
  busy.value = op
  try {
    const r = await api.maintenance(op)
    if (r.columns) check.value = { op, ok: r.ok, columns: r.columns, rows: r.rows ?? [], ms: r.ms }
    else toast({ title: `${OPS.find((o) => o.op === op)?.label} finished`, content: fmtMs(r.ms) + (r.size ? ' · ' + fmtBytes(r.size) : ''), tone: 'success' })
    await load()
    if (op === 'vacuum' || op === 'reindex') dataChanged()
  } catch (e) {
    toast({ title: 'Failed', content: errText(e), tone: 'error' })
  } finally {
    busy.value = null
  }
}

async function saveCopy() {
  const path = await tiny.dialog.saveFile({ types: ['db', 'sqlite'], name: (state.db?.name.replace(/\.\w+$/, '') ?? 'copy') + ' copy.db' })
  if (!path) return
  busy.value = 'copy'
  try {
    await api.maintenance('vacuum_into', path)
    toast({ title: 'Saved a compacted copy', content: path, tone: 'success' })
  } catch (e) {
    toast({ title: 'Couldn’t save a copy', content: errText(e), tone: 'error' })
  } finally {
    busy.value = null
  }
}

async function reveal() {
  if (state.db) void tiny.app.shell.reveal(state.db.path).catch(() => {})
}

const journalOptions = ['delete', 'truncate', 'persist', 'memory', 'wal', 'off'].map((v) => ({ label: v.toUpperCase(), value: v }))
const syncOptions = [{ label: 'OFF', value: 0 }, { label: 'NORMAL', value: 1 }, { label: 'FULL', value: 2 }, { label: 'EXTRA', value: 3 }]
void refreshSchema
</script>

<template>
  <div class="Info">
    <div v-if="info && state.db" class="Wrap">
      <div class="Head">
        <img :src="mouse" alt="" class="Logo" />
        <div class="HeadText">
          <h2>{{ state.db.name }}</h2>
          <div class="mono subdued small Path" @click="reveal" :title="state.db.path">{{ state.db.path }}</div>
          <div class="Tags">
            <Badge size="small">SQLite {{ info.sqliteVersion }}</Badge>
            <Badge v-if="state.db.readOnly" size="small" status="warning">read-only</Badge>
            <Badge size="small" status="info">{{ info.journalMode.toUpperCase() }}</Badge>
            <Badge size="small">{{ info.encoding }}</Badge>
          </div>
        </div>
        <span class="spacer" />
        <Button size="small" icon="mdi:refresh" @click="load">Refresh</Button>
        <Button size="small" icon="mdi:content-copy" :loading="busy === 'copy'" @click="saveCopy">Save a copy…</Button>
      </div>

      <div class="Stats">
        <div class="Stat"><span class="n">{{ fmtBytes(info.size) }}</span><span class="l">file size</span></div>
        <div class="Stat" v-if="info.walSize"><span class="n">{{ fmtBytes(info.walSize) }}</span><span class="l">write-ahead log</span></div>
        <div class="Stat"><span class="n">{{ counts.tables }}</span><span class="l">tables</span></div>
        <div class="Stat"><span class="n">{{ counts.views }}</span><span class="l">views</span></div>
        <div class="Stat"><span class="n">{{ counts.indexes }}</span><span class="l">indexes</span></div>
        <div class="Stat"><span class="n">{{ counts.triggers }}</span><span class="l">triggers</span></div>
        <div class="Stat"><span class="n">{{ counts.rows.toLocaleString() }}</span><span class="l">rows in all</span></div>
        <div class="Stat"><span class="n">{{ info.pageCount.toLocaleString() }}</span><span class="l">pages × {{ fmtBytes(info.pageSize) }}</span></div>
        <div class="Stat"><span class="n">{{ freePct }}%</span><span class="l">free pages ({{ info.freelistCount.toLocaleString() }})</span></div>
      </div>

      <div class="Cols">
        <section>
          <header><h3>Settings</h3></header>
          <div class="Rows">
            <div class="Row">
              <div><strong>Journal mode</strong><div class="subdued small">WAL lets readers and a writer work at once.</div></div>
              <div class="Ctl"><Select :model-value="info.journalMode.toLowerCase()" :options="journalOptions" :disabled="ro" @update:model-value="setPragma('journal_mode', $event)" /></div>
            </div>
            <div class="Row">
              <div><strong>Foreign keys</strong><div class="subdued small">Enforce REFERENCES constraints on this connection.</div></div>
              <div class="Ctl"><ToggleSwitch :model-value="info.foreignKeys" @update:model-value="setPragma('foreign_keys', $event ? 'on' : 'off')" /></div>
            </div>
            <div class="Row">
              <div><strong>Synchronous</strong><div class="subdued small">How hard SQLite waits for the disk.</div></div>
              <div class="Ctl"><Select :model-value="info.synchronous" :options="syncOptions" @update:model-value="setPragma('synchronous', String($event))" /></div>
            </div>
            <div class="Row">
              <div><strong>user_version</strong><div class="subdued small">An integer apps use for schema migrations.</div></div>
              <div class="Ctl Uv">
                <TextField v-model="userVersion" type="number" :disabled="ro" @keydown.enter="setPragma('user_version', userVersion)" />
                <Button size="small" :disabled="ro || userVersion === String(info.userVersion)" @click="setPragma('user_version', userVersion)">Set</Button>
              </div>
            </div>
            <div class="Row">
              <div><strong>application_id</strong></div>
              <div class="Ctl mono">{{ info.applicationId }}</div>
            </div>
            <div class="Row">
              <div><strong>Auto-vacuum</strong></div>
              <div class="Ctl mono">{{ info.autoVacuum }}</div>
            </div>
            <div class="Row">
              <div><strong>Cache size</strong></div>
              <div class="Ctl mono">{{ info.cacheSize < 0 ? fmtBytes(-info.cacheSize * 1024) : info.cacheSize + ' pages' }}</div>
            </div>
          </div>
        </section>

        <section>
          <header><h3>Maintenance</h3></header>
          <div class="Ops">
            <button v-for="o in OPS" :key="o.op" class="Op" :disabled="!!busy || (o.writes && ro)" @click="runOp(o.op)">
              <Icon :icon="busy === o.op ? 'mdi:loading' : o.icon" :class="{ spin: busy === o.op }" />
              <span><strong>{{ o.label }}</strong><span class="subdued small">{{ o.help }}</span></span>
            </button>
          </div>
          <div v-if="check" class="Check" :class="{ ok: check.ok }">
            <div class="CheckHead">
              <Icon :icon="check.ok ? 'mdi:check-circle' : 'mdi:alert'" />
              <strong>{{ OPS.find((o) => o.op === check!.op)?.label }}: {{ check.ok ? 'no problems found' : `${check.rows.length} problem${check.rows.length === 1 ? '' : 's'}` }}</strong>
              <span class="subdued small">{{ fmtMs(check.ms) }}</span>
            </div>
            <table v-if="!check.ok" class="mono small">
              <thead><tr><th v-for="c in check.columns" :key="c">{{ c }}</th></tr></thead>
              <tbody><tr v-for="(r, i) in check.rows.slice(0, 100)" :key="i"><td v-for="(v, j) in r" :key="j">{{ display(v) }}</td></tr></tbody>
            </table>
          </div>
        </section>
      </div>

      <section>
        <header>
          <h3>Compile options</h3>
          <span class="spacer" />
          <Button size="small" type="plain" @click="showOptions = !showOptions">{{ showOptions ? 'Hide' : 'Show' }} {{ info.compileOptions.length }}</Button>
        </header>
        <div v-if="showOptions" class="Opts mono small">
          <span v-for="o in info.compileOptions" :key="o">{{ o }}</span>
        </div>
      </section>
    </div>
    <div v-else class="Loading subdued">Reading…</div>
  </div>
</template>

<style scoped>
.Info {
  height: 100%;
  overflow: auto;
  background: var(--octans-surface-app);
}

.Wrap {
  padding: 18px 22px 40px;
  max-width: 1100px;
}

.Head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}

.Logo {
  width: 56px;
  height: 56px;
  border-radius: 13px;
  box-shadow: 0 0 0 1px var(--octans-border);
}

.HeadText {
  min-width: 0;
}

.Head h2 {
  margin: 0;
  font-size: 20px;
}

.Path {
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 560px;
  user-select: text;
}

.Tags {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}

.spacer {
  flex: 1;
}

.small {
  font-size: 11.5px;
}

.Stats {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}

.Stat {
  background: var(--octans-surface);
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-box);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
}

.Stat .n {
  font-size: 20px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.Stat .l {
  font-size: 11.5px;
  color: var(--octans-text-subdued);
}

.Cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

section {
  background: var(--octans-surface);
  border: 1px solid var(--octans-border);
  border-radius: var(--octans-radius-box);
  margin-bottom: 14px;
  overflow: hidden;
}

section > header {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--octans-border);
}

h3 {
  margin: 0;
  font-size: 13px;
}

.Rows {
  display: flex;
  flex-direction: column;
}

.Row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--octans-border);
  font-size: 13px;
}

.Row:last-child {
  border-bottom: 0;
}

.Ctl {
  width: 160px;
  flex: none;
  display: flex;
  justify-content: flex-end;
}

.Uv {
  gap: 6px;
  align-items: center;
}

.Ops {
  display: grid;
  grid-template-columns: 1fr 1fr;
}

.Op {
  font: inherit;
  color: var(--octans-text);
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--octans-border);
  border-right: 1px solid var(--octans-border);
  padding: 10px 12px;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  text-align: left;
  font-size: 13px;
}

.Op > span {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.Op:hover:not(:disabled) {
  background: var(--octans-surface-hover);
}

.Op:disabled {
  color: var(--octans-text-disabled);
}

.Op :deep(svg) {
  font-size: 18px;
  margin-top: 1px;
  color: var(--octans-text-primary);
}

.spin {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.Check {
  padding: 10px 12px;
  background: var(--octans-error-surface);
}

.Check.ok {
  background: var(--octans-success-surface);
}

.CheckHead {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.Check table {
  margin-top: 8px;
  border-collapse: collapse;
}

.Check th,
.Check td {
  text-align: left;
  padding: 2px 8px;
}

.Opts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 10px 12px;
  color: var(--octans-text-subdued);
}

.Loading {
  padding: 40px;
  text-align: center;
}
</style>
