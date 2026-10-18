/** Clear persisted query cache and offline queue on logout / user switch. */
export async function clearOfflineUserSession() {
  try {
    localStorage.removeItem('ship_erp_query_cache')
  } catch {
    /* ignore */
  }
  try {
    const open = indexedDB.open('ship-erp-offline')
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const names = ['mutation_queue', 'temp_id_map'] as const
    for (const store of names) {
      if (db.objectStoreNames.contains(store)) {
        const tx = db.transaction(store, 'readwrite')
        tx.objectStore(store).clear()
      }
    }
    db.close()
  } catch {
    /* ignore */
  }
}
