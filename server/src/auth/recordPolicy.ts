import type { PrismaClient, UserRole } from '@prisma/client'

/**
 * Which roles may archive/restore and which may permanently delete people records
 * (customers, merchants, employees, drivers). Only an Admin can change this.
 * Stored in app_settings under "recordPolicy". Admin always keeps both rights.
 */
export interface RecordPolicy {
  archive: UserRole[]
  delete: UserRole[]
}

export const POLICY_ROLES: UserRole[] = ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE']

export const DEFAULT_RECORD_POLICY: RecordPolicy = {
  archive: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE'],
  delete: ['OWNER', 'ADMIN'],
}

const KEY = 'recordPolicy'
let cache: { at: number; policy: RecordPolicy } | null = null
const TTL_MS = 5_000

/** Keeps only known roles, drops the driver role, and makes sure Admin is always allowed. */
export function normalizeRecordPolicy(raw: Partial<Record<keyof RecordPolicy, unknown>> | null | undefined): RecordPolicy {
  const pick = (value: unknown, fallback: UserRole[]): UserRole[] => {
    const list = Array.isArray(value) ? value.filter((r): r is UserRole => POLICY_ROLES.includes(r as UserRole)) : fallback
    return [...new Set<UserRole>([...list, 'ADMIN'])]
  }
  return { archive: pick(raw?.archive, DEFAULT_RECORD_POLICY.archive), delete: pick(raw?.delete, DEFAULT_RECORD_POLICY.delete) }
}

export async function getRecordPolicy(prisma: PrismaClient): Promise<RecordPolicy> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.policy
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } })
  const policy = normalizeRecordPolicy((row?.value as Partial<RecordPolicy> | undefined) ?? null)
  cache = { at: Date.now(), policy }
  return policy
}

export async function saveRecordPolicy(prisma: PrismaClient, input: Partial<RecordPolicy>): Promise<RecordPolicy> {
  const policy = normalizeRecordPolicy(input)
  await prisma.appSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: policy as never },
    update: { value: policy as never },
  })
  cache = { at: Date.now(), policy }
  return policy
}

export function clearRecordPolicyCache() {
  cache = null
}
