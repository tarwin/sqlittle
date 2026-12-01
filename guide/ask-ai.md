# Ask AI

On a Mac with Apple Intelligence, SQLittle can write SQL from a sentence. It uses Apple's on-device model, so your schema and your question never leave the computer. There's no account, no API key and no cost.

It needs macOS 26 with Apple Intelligence turned on in System Settings. On other Macs, Windows and Linux, the AI commands don't appear. Just after you turn Apple Intelligence on, the model may still be downloading, and the button stays greyed out until it's ready.

## Writing a query

Press <kbd>⌘J</kbd>, or click the sparkle button in a query tab, and describe what you want:

> the ten most played tracks with their artist

SQLittle sends the model your question and a short description of your tables and columns. The SQL comes back into the editor, selected, under a comment with your question. It never runs by itself. Read it, then press <kbd>⌘↩</kbd>.

## Changing a query

Select some SQL first, then press <kbd>⌘J</kbd>. Now the bar asks how it should change, such as "only rows from 2024, sorted by name", and the answer replaces the selection.

## Explain and fix

Right-click a statement in the editor:

- **Explain with AI** describes what it does in plain English. You can copy the explanation or insert it above the statement as a comment.
- **Fix with AI** rewrites a statement that fails, using the error from the last run or from SQLite.

## How far to trust it

The model is small and runs on your Mac. It's good at joins, grouping and date filters on the schema it's shown. It gets things wrong, especially with many tables or unusual names.

So SQLittle has SQLite compile every answer before showing it. If it doesn't compile, the model gets one more try with the error. An answer that still fails comes with a warning, and SQLittle never runs anything for you.
