import { apiRequest } from './client'
import type { Permission } from '../auth/permissions'
import type { ApiUserRole } from '../auth/permissions'

export interface ApiUserAdmin {
  id: string
  name: string
  email: string
  phone?: string | null
  role: ApiUserRole
  active: boolean
  driverId?: string | null
  lastLoginAt?: string | null
  createdAt: string
  updatedAt?: string
  permissionGrants?: string[]
  permissionDenies?: string[]
  permissions: Permission[]
  mustChangePassword?: boolean
  lockedUntil?: string | null
  failedLoginCount?: number
  passwordChangedAt?: string | null
  /** Returned once, only when an account is created without a chosen password. */
  temporaryPassword?: string
}

export const usersApi = {
  list: () => apiRequest<ApiUserAdmin[]>('/users'),

  create: (input: {
    name: string
    email: string
    /** Leave out to get a strong temporary password back. */
    password?: string
    phone?: string
    role: ApiUserRole
    driverId?: string | null
    active?: boolean
    permissions?: Permission[]
  }) => apiRequest<ApiUserAdmin>('/users', { method: 'POST', body: input }),

  update: (
    id: string,
    input: {
      name?: string
      phone?: string | null
      role?: ApiUserRole
      active?: boolean
      driverId?: string | null
      password?: string
      permissions?: Permission[]
    },
  ) => apiRequest<ApiUserAdmin>(`/users/${id}`, { method: 'PATCH', body: input }),

  /** A new temporary password, shown once. The person must choose their own at the next sign in. */
  resetPassword: (id: string) =>
    apiRequest<{ temporaryPassword: string; sessionsEnded: number }>(`/users/${id}/reset-password`, { method: 'POST' }),

  unlock: (id: string) => apiRequest<{ ok: true }>(`/users/${id}/unlock`, { method: 'POST' }),

  signOutEverywhere: (id: string) =>
    apiRequest<{ sessionsEnded: number }>(`/users/${id}/sign-out-everywhere`, { method: 'POST' }),

  getRecordPolicy: () => apiRequest<ApiRecordPolicyResponse>('/users/record-policy'),

  saveRecordPolicy: (policy: Partial<ApiRecordPolicy>) =>
    apiRequest<ApiRecordPolicyResponse>('/users/record-policy', { method: 'PUT', body: policy }),
}

/** Which roles may archive/restore and which may permanently delete people records. Set by the Admin. */
export interface ApiRecordPolicy {
  archive: ApiUserRole[]
  delete: ApiUserRole[]
}

export interface ApiRecordPolicyResponse {
  policy: ApiRecordPolicy
  roles: ApiUserRole[]
}
