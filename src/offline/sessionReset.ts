import { forgetOfflineUser } from './offlineIdentity'

/**
 * On sign-out, a user switch or an ended session: forget the saved lists and who was signed in.
 *
 * Work saved for sending later (the offline queue) is NOT erased here. Each item belongs to the person who made it
 * and is only sent while that person is signed in again, so an ended session or a sign-out never loses goods or
 * customers typed in with no connection. Items can still be discarded one by one in the Sync Center.
 */
export async function clearOfflineUserSession() {
  try {
    localStorage.removeItem('ship_erp_query_cache')
  } catch {
    /* ignore */
  }
  forgetOfflineUser()
}
