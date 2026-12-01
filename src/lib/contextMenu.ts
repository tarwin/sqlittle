// One app-wide right-click menu, drawn with Octans' ActionList at the pointer.
import { reactive } from 'vue'
import type { ActionListItemType, ActionListSectionType } from '@octans/ui'

export type MenuItem = ActionListItemType
export type MenuSection = ActionListSectionType

export const contextMenu = reactive({
  open: false,
  x: 0,
  y: 0,
  sections: [] as MenuSection[],
})

export function showContextMenu(e: MouseEvent | { clientX: number; clientY: number }, sections: (MenuSection | false | null | undefined)[]) {
  if ('preventDefault' in e) { e.preventDefault(); e.stopPropagation() }
  const list = sections.filter((s): s is MenuSection => !!s && s.items.length > 0)
  if (!list.length) return
  contextMenu.sections = list
  contextMenu.x = e.clientX
  contextMenu.y = e.clientY
  contextMenu.open = true
}

export function hideContextMenu() {
  contextMenu.open = false
}
