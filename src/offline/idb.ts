import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { QueueItem } from './types'

interface ShipErpOfflineDb extends DBSchema {
  mutation_queue: {
    key: string
    value: QueueItem
    indexes: { 'by-status': QueueItem['status']; 'by-created': string }
  }
  temp_id_map: {
    key: string
    value: { tempId: string; serverId: string; kind: string; mappedAt: string }
  }
}

const DB_NAME = 'ship-erp-offline'
const DB_VERSION = 1

let dbPromise: Promise<IDBPDatabase<ShipErpOfflineDb>> | null = null

export function getOfflineDb() {
  if (!dbPromise) {
    dbPromise = openDB<ShipErpOfflineDb>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const queue = db.createObjectStore('mutation_queue', { keyPath: 'id' })
        queue.createIndex('by-status', 'status')
        queue.createIndex('by-created', 'createdAt')
        db.createObjectStore('temp_id_map', { keyPath: 'tempId' })
      },
    })
  }
  return dbPromise
}
