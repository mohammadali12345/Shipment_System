import { apiRequest } from './client'

export type WorkArea = 'turkey' | 'lebanon' | 'finance'

export interface WorkQueue {
  key: string
  label: string
  hint: string
  count: number
  /** "<list>:<queue>" — the list and queue that show exactly these records. */
  to: string
  tone: 'todo' | 'waiting' | 'problem'
}

export const workApi = {
  summary: (area: WorkArea, signal?: AbortSignal) =>
    apiRequest<{ area: WorkArea; queues: WorkQueue[] }>(`/work/summary?area=${area}`, { signal }),
}
