import { apiRequest, markSignedIn, markSignedOut } from './client'
import type { ApiUser } from './types'

export const authApi = {
  login: async (email: string, password: string) => {
    const result = await apiRequest<{ user: ApiUser }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    })
    markSignedIn()
    return result
  },
  logout: async () => {
    try {
      await apiRequest<{ ok: boolean }>('/auth/logout', { method: 'POST' })
    } finally {
      markSignedOut()
    }
  },
  me: () => apiRequest<ApiUser>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ ok: true; otherSessionsEnded: number }>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),
}
