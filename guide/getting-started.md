# Getting started

SQLittle opens SQLite database files, the `.db`, `.sqlite` and `.sqlite3` files that a huge number of apps keep their data in. You can browse their tables, edit rows, run SQL and change the schema. It's free, it runs on macOS, Windows and Linux, and it needs no account.

![The tracks table of the sample database](/shots/browse.webp)

## Install

::: download [Download SQLittle](https://apps.tarwin.art/sqlittle/)
macOS (Apple Silicon and Intel), Windows and Linux. Free, and it updates itself.
:::

On a Mac, open the `.dmg` and drag SQLittle to Applications. On Windows, unzip it and run `sqlittle.exe`. On Linux, unpack the tarball and run `sqlittle`.

## Try the sample

The welcome window has a **Try the sample** button. It builds a small music library: artists, albums, tracks, listeners, and 100,000 listens to give the grid and the query planner something to chew on. There's a view, a trigger, two indexes, JSON in a text column and a `WITHOUT ROWID` table too.

Each click builds a fresh copy, so edit and break whatever you like.

![The welcome window](/shots/welcome.webp)

## Open a database

Any of these work:

- **Open database…** on the welcome window, or **File › Open Database…** <kbd>⌘O</kbd>.
- **File › Open Recent**, or a database in the welcome window's Recent list.
- Drop a database file anywhere on the window.
- Double-click a `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db` or `.sl3` file in Finder, or use **Open With › SQLittle**.
- **File › Open Any File…** for a database with some other extension.

SQLittle opens the database's first table. Next time, it reopens the tabs you had.

### Read-only

**File › Open Read-Only…** <kbd>⇧⌘O</kbd> opens a database so nothing can change it: editing, importing and the table designer are turned off, and SQL that writes fails. Use it on databases that belong to another app, such as a browser's history or `~/Library/Messages/chat.db`, especially while that app is running.

## Make a new database

**New database…** <kbd>⌘N</kbd> asks where to save an empty file and opens a query tab with a `CREATE TABLE` to start from. Or click **+** next to Tables in the sidebar to use the [table designer](./designing).

## A quick tour

- The **sidebar** lists tables, views, indexes and triggers, with row counts. Click a twisty to see a table's columns.
- **Tabs** above the grid hold tables, queries, the diagram and the database page.
- The **title bar** shows the open databases as tabs of their own. See [Databases, tabs and windows](./databases).
- The **status bar** shows the file's path, staged changes, an open transaction, and the database's size.
- <kbd>⌘K</kbd> opens the command palette. It searches tables, columns, open tabs and every command.

![The command palette](/shots/palette.webp)
