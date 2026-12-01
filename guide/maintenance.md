# Database info and maintenance

**Database › Database Info & Maintenance** <kbd>⌥⌘I</kbd>, or the ⓘ in the status bar, opens a page about the whole database.

![The database page](/shots/info.webp)

At the top are the file's path, its SQLite version and text encoding, its size, and how many tables, views, indexes, triggers and rows it has. It also shows the page count and page size, and how much of the file is free pages.

## Settings

These change how SQLite treats the file, or this connection to it:

- **Journal mode.** `DELETE` is SQLite's default. `WAL` lets readers and a writer work at once, and is what many apps use. In WAL mode a database is really three files, `name.db`, `name.db-wal` and `name.db-shm`, so copy all three, or use Save a copy.
- **Foreign keys.** SQLite only enforces `REFERENCES` constraints when they're switched on, and only for the connection that switched them on. They're off unless you turn them on here.
- **Synchronous.** How hard SQLite waits for the disk on each commit. `FULL` is safest. `NORMAL` is fine in WAL mode. `OFF` is fast and can lose data in a power cut.
- **user_version.** A number apps use to track their own schema version. SQLittle shows it and lets you set it.

The application id, auto-vacuum setting and cache size are shown too, and the compile options of the SQLite that SQLittle uses.

## Maintenance

- **Integrity check** reads every page and index, looking for corruption.
- **Quick check** is the same without comparing indexes to tables.
- **Foreign key check** lists rows whose foreign key points at nothing.
- **Vacuum** rebuilds the file, reclaiming free pages, so it gets smaller after big deletes.
- **Analyze** gathers statistics the query planner uses.
- **Optimize** runs `PRAGMA optimize`, which analyzes only what needs it.
- **Reindex** rebuilds every index.
- **WAL checkpoint** copies the write-ahead log into the database and empties it.

## Save a copy

**Save a copy…**, also under **File › Save a Copy of the Database…**, writes a clean, compact copy of the database to a new file with `VACUUM INTO`. It's safe while the database is in use, and it includes whatever is in the WAL file. It's the right way to back up or send someone a database.
