import { checkApiHealth } from '../api/client'

const ONLINE_REQUIRED =
  'This financial operation requires a connection to the server.'

const SERVER_REQUIRED = 'This operation requires a connection to the server.'

/** Shared guard for finance/import/export/document mutations. Never queues. */
export async function assertOnlineForMutation(
  message: string = ONLINE_REQUIRED,
): Promise<void> {
  if (!navigator.onLine) throw new Error(message)
  const ok = await checkApiHealth()
  if (!ok) throw new Error(message)
}

export { ONLINE_REQUIRED, SERVER_REQUIRED }
