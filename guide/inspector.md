# The value inspector

The inspector shows the whole of one value: long text, JSON, or a blob. Open it with the panel button at the right of a table's toolbar, by choosing **Inspect Value** on a cell's right-click menu, or by double-clicking a cell you can't edit in place. It follows the selected cell.

![JSON from the listeners table, pretty-printed](/shots/inspector.webp)

## Views of a value

- **Text** shows the value as it is.
- **JSON** pretty-prints it and says if it isn't valid JSON. **{ }** pretty-prints and **{…}** minifies.
- **Hex** shows a blob's bytes, with their text beside them.
- **Image** previews a blob that holds an image.

The header shows the column and its type, and the size of the value.

## Changing a value

Edit the text and press **Apply** or <kbd>⌘↩</kbd>. Like any edit, it's staged until you save. **Set NULL** stages a NULL, and **Load file…** stages a file's contents as a blob.

**Save…** writes the value to a file. Use it to get an image or a document out of a blob.
