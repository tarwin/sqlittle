# Databases, tabs and windows

## Several databases in one window

Every database you open gets a tab in the title bar. Click one to switch. Each comes back with its own tabs, exactly as you left them.

Only the database you're looking at has a connection. Switching closes one connection and opens the other. So if you have staged edits or a [transaction you started](./queries#transactions) in the one you're leaving, SQLittle asks first.

Drag database tabs to reorder them. Right-click one to move it to a window of its own, reveal the file in Finder, copy its path, close it, or close the others. Middle-click closes it, and so does <kbd>⇧⌘W</kbd> for the current one. Closing a database on purpose forgets its tabs. The **+** after the tabs opens another database, or one of the recent ones.

## Two databases side by side

Give a database a window of its own when you want to look at two at once:

- **File › Open in New Window…** <kbd>⌥⌘O</kbd>
- **File › New Window** <kbd>⇧⌘N</kbd>
- **Move to New Window** on a database tab's right-click menu.

Each window has its own connection. If you open a database that is already open in another window, SQLittle brings that window to the front instead of opening it twice.

## Tabs inside a database

A table you click in the sidebar opens in a *preview* tab, with its name in italics. The next table you click replaces it, so browsing around doesn't pile up tabs. To keep a table open, double-click it in the sidebar, double-click its tab, or choose **Keep Open** on the tab's right-click menu. A preview tab with staged edits is never replaced.

- <kbd>⌘T</kbd> opens a new query tab. So does double-clicking the empty part of the tab bar.
- <kbd>⌘W</kbd> closes a tab.
- <kbd>⌘1</kbd> to <kbd>⌘8</kbd> go to a tab, <kbd>⌘9</kbd> to the last.
- <kbd>⌃⇥</kbd> and <kbd>⌃⇧⇥</kbd>, or <kbd>⇧⌘]</kbd> and <kbd>⇧⌘[</kbd>, go to the next and previous tab.
- Drag tabs to reorder them. Right-click one to close it, the others, or the tabs to its right, or to duplicate a query.

## What SQLittle remembers

- The open databases, and each one's tabs and queries. Turn off reopening at launch in [Settings](./settings).
- Up to 12 recent databases.
- The last 500 queries you ran, plus any you starred. See [history](./queries#history).
- Where you put each table in the [diagram](./understanding#the-diagram), per database.
- Panel sizes, the theme, density, size and your shortcuts.

None of it lives in your database files. SQLittle never writes to a database unless you save, run SQL, import, or run maintenance.
