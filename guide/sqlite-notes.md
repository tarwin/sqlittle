# SQLite notes

A few things about SQLite that surprise people, and what SQLittle does about them.

## ALTER TABLE does less than you'd think

SQLite can rename a table, rename a column, add a column and drop a column. It can't change a column's type, add or remove a primary key, or add a constraint to an existing column. The official answer is to build a new table and copy the rows across. The [table designer](./designing#how-changes-are-made) does that for you, inside a savepoint, and checks foreign keys before it commits.

## Column types are suggestions

Unless a table is `STRICT`, any column can hold any type. A column declared `INTEGER` can hold `'twelve'`. The type only decides how SQLite tries to convert what you store, which it calls the column's *affinity*. [Column statistics](./understanding#column-statistics) show the types a column really holds. SQLittle stores what you type according to the column's affinity, so `42` goes in as a number in an `INTEGER` column and as text in a `TEXT` column.

## Foreign keys are off unless you turn them on

`REFERENCES` constraints are only enforced when `PRAGMA foreign_keys = ON`, and that setting belongs to each connection, not the file. An app that relies on foreign keys turns them on each time it connects. SQLittle leaves them off, so you can open and fix a database with broken references. Turn it on in [Database info](./maintenance#settings), and run a **Foreign key check** to find rows that point at nothing.

## Big integers

SQLite stores integers up to 9,223,372,036,854,775,807, but JavaScript numbers are only exact up to 9,007,199,254,740,991. A tool that reads them as JavaScript numbers rounds them, so an id of 9007199254740993 comes back as …992. SQLittle reads, shows and writes integers above that limit as exact text, and stores them back as integers.

## WAL files

A database in WAL mode keeps recent changes in a second file, `name.db-wal`, until a checkpoint copies them in. A copy of `name.db` without its `-wal` file can be missing recent changes. Use **Save a copy**, which writes everything into one file, or run a **WAL checkpoint** first. See [Database info and maintenance](./maintenance).

## Tables without a rowid

Most tables have a hidden `rowid`, and SQLittle uses it to find the rows you edit. A `WITHOUT ROWID` table is found by its primary key instead, and that works too. A view, or a table with neither, can't be edited, because there's no way to say which row you mean.

## Other apps' databases

Many Mac apps keep their data in SQLite: Messages, Photos, Safari, Notes, and most browsers. Open those **read-only**, and preferably while the app is closed. Changing another app's database can break it, and a busy app may lock the file while you read it.
