# Designing tables

The table designer creates tables and changes existing ones. Open it with **+** next to Tables in the sidebar or **Database › New Table…** for a new one. For an existing table, use **Edit Table…** on its right-click menu or **Edit table…** in its Structure view.

![Editing the tracks table](/shots/designer.webp)

Each column has a name, a type, and these switches:

- **PK**, primary key. Tick more than one for a primary key over several columns.
- **AI**, `AUTOINCREMENT`. Only for an `INTEGER PRIMARY KEY`.
- **NN**, `NOT NULL`.
- **UQ**, `UNIQUE`.
- **Default**, a value or an expression like `CURRENT_TIMESTAMP` or `(random())`.

The link button adds a foreign key or a `CHECK` constraint to the column. The arrows change the column order. **SQL** at the bottom shows exactly what will run.

Two options apply to the whole table. **WITHOUT ROWID** stores the table by its primary key, which saves space when that key isn't a plain integer. **STRICT** makes SQLite refuse values that don't match a column's type.

## How changes are made

SQLite's `ALTER TABLE` can rename a table, rename a column, add a column and drop a column. The designer uses it for exactly those, so they're quick even on a big table.

Anything else needs the table rebuilt. That includes changing a type, a key, a constraint or a default, or the column order. SQLittle does it the way the [SQLite docs](https://sqlite.org/lang_altertable.html#otheralter) describe:

1. Create a new table in the new shape.
2. Copy every row across.
3. Drop the old table and rename the new one into its place.
4. Re-create its indexes and triggers.
5. Check that every foreign key still points at something.

All of it runs in one savepoint with foreign keys switched off. If any step fails, or a foreign key check finds a broken reference, the whole thing is undone and the table is as it was.

::: warning Constraints the designer doesn't show
The designer doesn't model table-level `CHECK` constraints, `COLLATE`, multi-column `UNIQUE` or `FOREIGN KEY` clauses, or generated columns. A rebuild writes the table as the designer shows it, so those would be lost. When a table has any of them, the designer says so. Check the SQL before applying, or change the table with your own `ALTER` statements in a query tab.
:::

## Structure view

A table tab's **Structure** view lists its columns, indexes, foreign keys and triggers, and shows its `CREATE` statement. Right-click a column to rename it, drop it, index it or see its [statistics](./understanding#column-statistics). The buttons at the top edit, rename, empty or drop the table.

## Renaming, emptying and dropping

Right-click a table in the sidebar for **Rename…**, **Empty Table…**, which deletes every row and keeps the table, and **Drop Table…**. Each one asks first. Renaming a table also updates foreign keys in other tables that point at it.
