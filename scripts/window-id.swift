// Prints the window number of SQLittle's on-screen window (for
// `screencapture -l`). Used by screenshots.sh. The window is titled
// "SQLittle" with no database open, else after the database ("SQLittle
// Sample.db"); a title must equal one of the arguments or start with it
// followed by a space or a dot, so a terminal titled "sqlittle" doesn't count.
import CoreGraphics
let want = CommandLine.arguments.dropFirst()
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
for w in list where (w[kCGWindowLayer as String] as? Int) == 0 {
  guard let name = w[kCGWindowName as String] as? String, let id = w[kCGWindowNumber as String] as? Int else { continue }
  if want.contains(where: { name == $0 || name.hasPrefix($0 + " ") || name.hasPrefix($0 + ".") }) {
    print(id)
    break
  }
}
