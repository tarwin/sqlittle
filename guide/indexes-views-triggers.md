# Indexes, views and triggers

## Indexes

An index makes lookups, joins and sorts on its columns fast, at the cost of some space and slower writes. If a [query plan](./queries#query-plans) shows `SCAN` on a big table you filter or join on, an index is what's missing.

Create one with **Database › New Index…**, with **Index this Column…** on a column in the Structure view, or with **New Index…** on the Indexes section's right-click menu in the sidebar. Choose the table and columns, and optionally:

- **UNIQUE**, to refuse duplicate values.
- **WHERE**, for a partial index that covers only some rows, such as `deleted_at IS NULL`. It's smaller, and SQLite uses it for queries with the same condition.

Drop an index from the Structure view, or with **Drop Index…** on its right-click menu in the sidebar. Indexes SQLite made itself for a `PRIMARY KEY` or `UNIQUE` constraint can't be dropped on their own.

## Views

A view is a saved `SELECT` that you can query like a table. **New View…** on the Views section's right-click menu opens a query tab with a `CREATE VIEW` to fill in. Run it with <kbd>⌘↩</kbd>.

Views open in the grid like tables, and they're read-only. To change one, right-click it, choose **Copy CREATE Statement**, and paste it into a query tab. Then drop the view and run your changed version.

## Triggers

A trigger runs SQL when rows are inserted, updated or deleted. The sample has one that adds to a track's play count for every listen that wasn't skipped. **New Trigger…** on the Triggers section's right-click menu opens a query tab with a `CREATE TRIGGER` to fill in.

The sidebar lists triggers. Right-click one to copy its SQL, open it in a query, or drop it.
