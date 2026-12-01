# Browsing tables

Click a table or view in the sidebar to open it. The grid only loads the rows you can see, 200 at a time, so a million-row table opens and scrolls as fast as a small one. Above the grid, the count says how many rows there are or how many match, and how long the last page took.

![Browsing the tracks table](/shots/browse.webp)

## Moving around

Click a cell, or move with the arrow keys. <kbd>⌘</kbd> with an arrow jumps to the edge, <kbd>Page Up</kbd> and <kbd>Page Down</kbd> move a screen at a time, and <kbd>Tab</kbd> moves right. Hold <kbd>⇧</kbd> to select a range. Click a row number to select whole rows. <kbd>⌘A</kbd> selects everything.

Drag a column's edge to resize it. Double-click the edge to fit the column to its contents.

## Sorting

Click a column header to sort by it. Click again for descending, and a third time to stop sorting by it. <kbd>⇧</kbd>-click another header to sort by it as well, so `artist` then `year` works.

## Searching

**Search all columns** in the toolbar finds rows where any column contains what you typed. It matches text anywhere in the value and ignores case for plain letters. Numbers and dates are searched as text, so `2024` finds every row with 2024 anywhere in it. <kbd>⌘F</kbd> jumps to the search field.

## Filters

Click the filter button, or right-click a header and choose **Filter on this Column…**, to add conditions. Each condition is a column, a test and a value. Conditions all have to match.

The tests are: contains, does not contain, `=`, `≠`, `<`, `>`, `≤`, `≥`, starts with, ends with, `LIKE`, `NOT LIKE`, in a list, not in a list, is NULL and is not NULL. A list is values separated by commas: `AU, NZ, UK`.

**SQL expression** adds a raw `WHERE` clause for anything the tests can't say, such as `plays > 1000 AND title LIKE '%love%'` or `json_extract(prefs, '$.theme') = 'dark'`. Press <kbd>↩</kbd> or **Apply** to filter.

![Filtering listens to skipped plays since June](/shots/filters.webp)

The quickest way to filter is from a cell. Right-click one and choose **Filter** to show only rows where that column equals the value, doesn't equal it, or is above or below it.

The SQL that produced the grid is at the bottom of the tab. The code button in the toolbar, **Open this view as SQL**, copies it into a new query tab with your sort, filters and search in place.

## Following foreign keys

A column that references another table has a link icon in its header. Each value in it has a → button that opens the row it points to, in a new tab filtered to that row.

To go the other way, right-click a row and look under **Referenced by**. It lists each table with a foreign key pointing at this row. Choose one to see the rows that point here. On an artist, that's their albums.

## Copying

<kbd>⌘C</kbd> copies the selection as tab-separated text, which pastes straight into a spreadsheet. Right-click for **Copy with Headers**, or **Copy as** CSV, JSON, SQL `INSERT` statements, Markdown, or a list of SQL values for an `IN (…)`.

## Views

Views open like tables, and you can sort, search, filter and export them. They're read-only. Rows in a table that has neither a rowid nor a primary key can't be told apart, so those tables are read-only too.

## Structure

The **Structure** switch at the top left of a table tab shows its columns, indexes, foreign keys, triggers and `CREATE` statement. See [Designing tables](./designing).

![The structure of the tracks table](/shots/structure.webp)
