# Writing queries

<kbd>⌘T</kbd> opens a query tab, and so does **Query** at the bottom of the sidebar. Type SQL in the top half, and the results show in the bottom half.

![A query with its results](/shots/query.webp)

## Running

- <kbd>⌘↩</kbd> runs the statement the cursor is in. If you selected some text, it runs the selection.
- <kbd>⇧⌘↩</kbd> runs every statement in the tab, in order. If one fails, the rest don't run.

Every statement gets its own result tab. Statements that change data report how many rows changed and the last inserted rowid. The **Messages** tab lists every statement with its row count and how long it took. An error is underlined in the editor and shown in its result tab, with **Show in editor** to jump to it.

The menu at the top right sets how many rows to fetch at a time: 100, 1,000, 10,000 or 100,000. Scroll to the bottom of the results and the next batch loads.

After a query changes data, open table tabs reload.

## Completion

The editor suggests as you type:

- table and view names,
- columns, including through aliases, so `t.` after `FROM tracks t` lists the columns of `tracks`,
- every SQLite function, with its arguments,
- `PRAGMA` names.

Drag a table or a column from the sidebar into the editor to insert its name. <kbd>⌘/</kbd> comments out the current line.

## Query plans

The plan button in the toolbar shows `EXPLAIN QUERY PLAN` for the statement at the cursor, as a tree. Look for `SCAN` on a big table where you expected `SEARCH … USING INDEX`. That usually means a missing index.

![The plan of the top albums query](/shots/plan.webp)

## Formatting

**Format SQL** <kbd>⌥⇧⌘F</kbd> lays out the statement, or the selection, with [sql-formatter](https://github.com/sql-formatter-org/sql-formatter).

## Snippets

The snippets button inserts a starting point at the cursor. It has `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `CREATE TABLE`, `CREATE INDEX`, a CTE, a recursive CTE, a window function, `json_each` and an upsert. Under **Inspect** are queries about the database itself: every table, table sizes from `dbstat`, the columns of every table, every foreign key, and an index usage plan.

## History

Every statement you run goes into history. Open it with the history button or **Database › Query History…** <kbd>⌘Y</kbd>. Show this database's queries, all of them, or only starred ones, and search. From the list you can replace the editor's text, insert at the cursor, or open the query in a new tab.

SQLittle keeps the last 500 queries. Star one to keep it for good.

## SQL files

The folder and disk buttons open and save `.sql` files. **File › Save Query As…** <kbd>⇧⌘S</kbd> saves under a new name. Drop a `.sql` file on the window to open it in a query tab.

To run a whole file against the database without opening it, use **File › Run SQL File…**. It runs in one transaction, unless the file starts and ends its own.

## Transactions

Run `BEGIN` and SQLittle notices. A banner says a transaction is open, and nothing you change is written until you **Commit**. **Roll back** throws it all away. The status bar shows it too, and SQLittle asks before closing the database with a transaction still open.

## Exporting results

The export button on a result tab, or **Export Results…** on its right-click menu, saves the full result, not just the rows loaded so far. See [Importing and exporting](./import-export).
