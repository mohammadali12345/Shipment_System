/**
 * Hides Archive / Restore / Deactivate / Activate / Delete menu entries from people who do not have
 * the matching right. The server enforces the same rule; this only keeps the menu honest.
 */
export function gateRecordItems<T extends { label: string }>(
  items: T[],
  rights: { archive: boolean; delete: boolean },
): T[] {
  return items.filter((item) => {
    if (['Archive', 'Restore', 'Deactivate', 'Activate'].includes(item.label)) return rights.archive
    if (item.label === 'Delete') return rights.delete
    return true
  })
}
