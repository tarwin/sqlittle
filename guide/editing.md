# Editing rows

Edits in SQLittle are staged. Nothing touches the database until you press **Save**, and then every staged change goes in one transaction. If any of them fails, none of them is written.

![Four staged changes: one new row, two edits and a deletion](/shots/edits.webp)

While you have staged changes:

- Edited cells are amber.
- New rows are green, at the top of the grid.
- Deleted rows are struck through.
- The tab shows how many changes it holds, and the bar above the grid and the status bar count them.

Press **Save** <kbd>⌘S</kbd> to write them, or **Discard** to drop them. <kbd>⌘Z</kbd> undoes the last edit and <kbd>⇧⌘Z</kbd> redoes it. Each tab keeps its own staged changes, so you can leave a half-finished edit in one table and look at another.

## Changing a value

- Double-click a cell, press <kbd>↩</kbd> or <kbd>F2</kbd>, or start typing.
- <kbd>↩</kbd> keeps the value and moves down. <kbd>Tab</kbd> keeps it and moves right. <kbd>Esc</kbd> cancels.
- <kbd>⌥↩</kbd> or <kbd>⇧↩</kbd> puts a new line in the value.

What you type is stored the way the column's type suggests. In an `INTEGER` or `REAL` column, `42` is stored as a number. In a `TEXT` column, it stays text. Numbers with leading zeros, such as postcodes, stay text, and integers too big for JavaScript are kept exact.

Blobs and long text are edited in the [value inspector](./inspector).

## Special values

Right-click a cell, or a selection of cells, and choose **Set to**:

- **NULL**, unless the column is `NOT NULL`.
- **Empty text**, which is not the same as NULL.
- **CURRENT_TIMESTAMP**, the time when you save, in UTC.
- **Unix time (now)**, seconds since 1970.
- **Random UUID**, a new version 4 UUID in each cell.
- **SQL expression…**, anything SQLite can work out, such as `datetime('now', '+7 days')` or `(SELECT max(id) FROM albums)`.

Expressions run when you save, not when you stage them. **Load from File…** puts a file's contents into the cell as a blob.

<kbd>⌫</kbd> on selected cells sets them to NULL where the column allows it.

## Adding, copying and deleting rows

- **Add Row** in the toolbar, or <kbd>⌥⌘N</kbd>, adds an empty row at the top. Columns you leave alone get their default, and an `INTEGER PRIMARY KEY` gets the next id.
- Right-click and choose **Duplicate Row** to copy selected rows into new ones.
- Select rows by their numbers and press <kbd>⌫</kbd>, or choose **Delete Row**, to strike them out.

## Pasting from a spreadsheet

Copy a block of cells from Numbers, Excel or Google Sheets, click a cell, and paste. The block fills cells to the right and down from there. If it has more rows than are left below, the extra become new rows. Paste one value over a selection to fill every selected cell with it. A cell that says `NULL` pastes as NULL.

## How saving finds the rows

SQLittle finds each changed row by its `rowid`, or by its primary key in a `WITHOUT ROWID` table. If someone else changed the same row in the meantime, your save still applies to it.

Deletes go in after updates and inserts. Foreign keys and `CHECK`, `UNIQUE` and `NOT NULL` constraints are checked by SQLite as usual. If one fails, the error says which, and your staged changes are still there to fix.
