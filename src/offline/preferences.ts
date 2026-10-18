const OFFLINE_ENABLED_KEY = 'ship_erp_offline_enabled'

export function getOfflineEnabled(): boolean {
  try {
    return localStorage.getItem(OFFLINE_ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

export function setOfflineEnabled(value: boolean): void {
  localStorage.setItem(OFFLINE_ENABLED_KEY, value ? '1' : '0')
}
