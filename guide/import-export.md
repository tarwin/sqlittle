# Importing and exporting

## Importing a CSV or TSV file

**File › Import CSV…** <kbd>⌘I</kbd>, the import button in the title bar, or dropping a `.csv`, `.tsv` or `.txt` file on the window all open the importer.

![Importing a CSV file as a new table](/shots/importCsv.webp)

SQLittle reads the start of the file, guesses whether the separator is a comma, semicolon, tab or pipe, and guesses each column's type from the values in it. It takes the first row as column names. Change any of these. **Empty fields become NULL** decides whether an empty field is NULL or empty text.

Then choose where the rows go:

- **New table** creates a table with the name and columns you see. Untick a column to leave it out, and rename or retype any of them.
- **Existing table** adds the rows to a table you already have. Each file column is matched to the table column with the same name. Pick another, or **skip** it.

The import runs in one transaction. If a row breaks a constraint, nothing is imported and the error says why.

To import straight into a table, right-click it in the sidebar and choose **Import CSV into Table…**.

## Exporting

**File › Export…** <kbd>⌘E</kbd>, the export button in a table's toolbar, or **Export…** on a table's right-click menu.

![Exporting the tracks table](/shots/export.webp)

Formats are CSV, TSV, JSON, JSON Lines, SQL `INSERT` statements, Markdown and HTML. For CSV and TSV, choose whether to write a header row. For the text formats, **Write NULL as** sets what a NULL becomes. It's empty unless you type something, such as `NULL` or `\N`.

If the table has filters or a search applied, tick **Only the rows matching the current filter and search** to export just those. A query's results export from the result tab's export button.

Blobs export as hex in the text formats and as base64 in JSON. Exports write to disk as they go, so a million rows don't need a million rows of memory.

## The whole database as SQL

**File › Export Database as SQL…**, or **Whole database (SQL)** in the export window, writes every table's `CREATE` statement and an `INSERT` for every row, like `sqlite3`'s `.dump`. Pick which tables to include. Indexes, views and triggers come along.

**File › Run SQL File…** runs such a file against a database, to rebuild it somewhere else.

## Copying

To copy some rows rather than export them, select them and use <kbd>⌘C</kbd>, or **Copy as** on the right-click menu. See [Browsing tables](./browsing#copying).
