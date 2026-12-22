const OFFLINE_ENABLED_KEY = 'ship_erp_offline_enabled'

/** On unless the person switched it off on this device: nobody should have to find a setting before the connection is lost. */
export function getOfflineEnabled(): boolean {
  try {
    return localStorage.getItem(OFFLINE_ENABLED_KEY) !== '0'
  } catch {
    return false
  }
}

export function setOfflineEnabled(value: boolean): void {
  localStorage.setItem(OFFLINE_ENABLED_KEY, value ? '1' : '0')
}
