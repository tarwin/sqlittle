# SQLittle

<img src="icon.png" alt="SQLittle icon" height="64" style="float: left; margin-right: 24px;">

<img src="guide/public/shots/edits.webp" alt="SQLittle with four staged changes in the sample database" width="640">

**⬇ Download:** [apps.tarwin.art/sqlittle](https://apps.tarwin.art/sqlittle/) or the [latest release](https://github.com/tarwin/sqlittle/releases/latest): macOS (Apple Silicon and Intel, signed & notarized), Windows, Linux (x86_64 and arm64). It updates itself.

A SQLite browser and editor. It's a [tinyjs](https://github.com/tarwin/tinyjsapp) app with a **Vue 3 + TypeScript**
frontend, uses [Octans UI](https://octans.dev/) for its components, and
**CodeMirror 6** for SQL.

## What it does

- **Open** with ⌘O, File › Open Recent, by dropping a file on the window, or by
  double-clicking a `.db` / `.sqlite` / `.sqlite3` / `.db3` / `.s3db` / `.sl3`
  file in Finder. Read-only mode is available too. Each database remembers
  its open tabs. **Try the sample** builds a small music library with
  100,000 listens to try things on.
- **Browse.** The grid is virtualised: rows load from disk 200 at a time, so a
  million-row table scrolls like a ten-row one. You can sort by clicking a
  header, search across all columns, and add filters per column (=, contains,
  starts with, IN, IS NULL, …) or as a raw `WHERE`. Foreign keys get a →
  button that opens the row they point to. "Referenced by" lists the rows
  that point back.
- **Edit.** Edits are staged and nothing is written until you press **Save**
  (⌘S) on the save bar, or **Discard**. Edited cells are amber, new rows
  green, deleted rows struck through, with undo/redo (⌘Z / ⇧⌘Z). You can paste
  a block from a spreadsheet to fill a selection, or let it run past the end
  to add rows. Other ways to set values: NULL, `CURRENT_TIMESTAMP`, a UUID,
  any SQL expression, or a file loaded into a blob. All staged changes go to
  the database in one transaction. Rows are matched by rowid or primary key,
  so `WITHOUT ROWID` tables work too.
- **Inspect.** A side panel shows the full cell value as text, formatted JSON
  (with a validity check), a hex dump, or a preview for image blobs.
- **Query.** The SQL editor completes table names, columns (aliases included),
  every SQLite function with its arguments, and `PRAGMA` names.
  - Run with ⌘↩ for the statement under the cursor, ⇧⌘↩ for everything.
  - Each statement gets its own result tab, plus a Messages tab with timings
    and row counts. Big results page in as you scroll.
  - Errors are underlined in the editor.
  - **Explain** shows the query plan as a tree.
  - **Format** uses sql-formatter.
  - **Ask AI** (⌘J; macOS 26 with Apple Intelligence on): describe a query in
    words and Apple's on-device model writes it, using your schema. Nothing
    leaves the Mac. Select some SQL first and it rewrites that instead.
    Suggestions go into the editor and are never run for you. SQLite compiles
    each one first, and if it fails the model gets a second try with the
    error.
    Right-click in the editor for **Explain with AI**, which describes a
    statement in plain English, and **Fix with AI**, which uses the error from
    the last run or from SQLite.
  - Snippets, query history (star the ones to keep), and opening/saving
    `.sql` files.
  - If you run a `BEGIN` without closing it, a banner offers Commit and
    Rollback.
- **Design.** The table designer creates tables and edits existing ones.
  - Renames, new columns, and dropped columns run as `ALTER TABLE`.
  - Anything SQLite can't alter in place (types, keys, constraints, column
    order) rebuilds the table safely. It creates the new shape, copies the
    rows, swaps it in, and re-creates indexes and triggers, all in one
    savepoint with a foreign key check before it commits.
  - You can also create indexes (including partial ones), rename, empty, or
    drop any object, and see the DDL.
- **Understand.**
  - Column statistics: NULLs, distinct values, range, the types actually
    stored, and the most common values. Click a value to filter by it.
  - An ER diagram you can drag around; positions are saved per database.
  - A Database page: journal mode, foreign keys, synchronous, and
    `user_version`. Maintenance runs integrity / quick / foreign key checks,
    VACUUM, ANALYZE, optimize, reindex, a WAL checkpoint, and **Save a copy**
    (`VACUUM INTO`). It also lists compile options.
- **Import / export.**
  - CSV/TSV import guesses the separator and column types, then creates a new
    table or maps columns onto an existing one.
  - Export to CSV, TSV, JSON, JSON Lines, SQL INSERTs, Markdown or HTML. You
    can export a whole table, just the filtered rows, or a query's results.
  - Full `.dump`-style SQL export, and Run SQL File to load one back.
- **Several databases.** Open databases sit as tabs in the title bar: click
  to switch, and each one comes back with its own tabs. Or give a database a
  window of its own (Open in New Window ⌥⌘O, New Window ⇧⌘N, or "Move to New
  Window" on its tab) to have two side by side. Each window has its own
  connection.
- **Get around.** A ⌘K command palette searches tables, columns, open tabs
  and every command. Settings (⌘,) has density (compact /
  regular / spacious), size (75–150%, also ⌘+ / ⌘− / ⌘0) and every keyboard
  shortcut. There's a
  full native menu bar, ⌘1–9 to switch tabs,
  right-click menus everywhere, and light, dark or system themes.

## How it's built

`backend/main.ts` is the whole database side. txiki ships SQLite natively
(`import { Database } from 'tjs:sqlite'`), so there's no driver to install
or bundle. A few things in it work around how `tjs:sqlite` behaves:

- **Integers above 2⁵³ survive.** `tjs:sqlite` reads and binds int64 as a
  double, so 9007199254740993 would come back as …992. To avoid that, big
  integers are selected as tagged text, shown as exact strings, and written
  back with `CAST(? AS INTEGER)`.
- **Every SELECT runs through a temp view.** `PRAGMA table_info` on that view
  gives column names even for empty results, and renames duplicates
  (`a`, `a:1`). Plain row objects would otherwise merge duplicate columns.
- **One connection per window.** Every api call carries the calling window's
  id (`meta.window`). Calls run one at a time, each with its own window's
  connection swapped in. Menu clicks reach every window, so the backend's
  `onMenu` passes each one on only to the window focused last.
- **Blobs and long text are previewed.** The grid gets a short preview, and
  the inspector fetches the full value when you open it.

The frontend shares its types with the backend (`src/shared/types.ts`), so
the bridge is typed from one end to the other. The grid
(`src/components/DataGrid.vue`) is written from scratch: virtual rows and
columns, range selection, keyboard navigation, in-place editing, and
clipboard copy/paste.

```sh
npm install
tinyjs dev      # vite dev server + native window, HMR included
tinyjs build    # icons + type-check + vite build, packaged as SQLittle.app
open sample.db  # after a build: opens in SQLittle via Open With
```

`npm run icons` regenerates `src/octansIcons.ts` (the Iconify icons the app
uses, bundled so they work offline). `npm run build` also does this.

The user guide is in `guide/` (VitePress, `npm run docs:dev`) and lives at
[apps.tarwin.art/sqlittle/docs](https://apps.tarwin.art/sqlittle/docs/).
Releasing and screenshots: see [RELEASING.md](RELEASING.md). SQLittle lived in
[tinyjsapp-examples](https://github.com/tarwin/tinyjsapp-examples) up to
0.1.8; its history came along.
