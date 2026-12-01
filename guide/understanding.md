# Statistics and the diagram

## Column statistics

Right-click a column header and choose **Column Statistics** to see what's really in a column:

- how many rows, NULLs, distinct values and empty strings,
- the smallest and largest value, the average and the sum for numbers, and the shortest and longest for text,
- the types actually stored, since SQLite lets a column hold mixed types,
- the most common values. Click one to filter the table by it.

![Statistics for listens.listener_id](/shots/stats.webp)

SQLittle works these out over the whole table, not a sample, and says how long it took.

## The diagram

**Database › Schema Diagram** <kbd>⌥⌘D</kbd> draws every table with its columns, and a line for each foreign key.

![The sample database's diagram](/shots/diagram.webp)

- Drag a table to move it. SQLittle remembers where you put it, per database.
- Drag the background to pan. <kbd>⌘</kbd>-scroll or the zoom buttons zoom.
- **Fit** shows everything. **Tidy** lays the tables out again.
- **Views** adds or hides views.
- Double-click a table to open it.
