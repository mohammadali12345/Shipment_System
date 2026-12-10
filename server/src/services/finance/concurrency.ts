import type { Prisma, PrismaClient } from '@prisma/client'
import { env } from '../../config/env.js'

/**
 * Safe ways to change money when several people (or one person tapping twice) act at the same moment.
 *
 * Rules every posting function follows:
 *  1. Do all of it in ONE database transaction (all postings and the audit row commit together or not at all).
 *  2. Lock the business record first (delivery, receiving, load), then the accounts, in a fixed order, and
 *     re-read the record AFTER the lock. A second request waits and then sees the first one's result.
 *  3. Lock several rows in ascending id order so two requests can never wait on each other (deadlock).
 *  4. The database repeats the guarantee with unique indexes and CHECK constraints, so a bug cannot post twice.
 */

export type Tx = Prisma.TransactionClient

export type LockableTable = 'deliveries' | 'receivings' | 'loads' | 'accounts' | 'shipments' | 'invoices' | 'users' | 'customers' | 'customer_orders' | 'depot_batches'

/** Locks one row until the transaction ends. Does nothing if the row does not exist. */
export async function lockRow(tx: Tx, table: LockableTable, id: string): Promise<void> {
  switch (table) {
    case 'deliveries': await tx.$queryRaw`SELECT id FROM deliveries WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'receivings': await tx.$queryRaw`SELECT id FROM receivings WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'loads': await tx.$queryRaw`SELECT id FROM loads WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'accounts': await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'shipments': await tx.$queryRaw`SELECT id FROM shipments WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'invoices': await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'users': await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'customers': await tx.$queryRaw`SELECT id FROM customers WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'depot_batches': await tx.$queryRaw`SELECT id FROM depot_batches WHERE id = ${id}::uuid FOR UPDATE`; return
    case 'customer_orders': await tx.$queryRaw`SELECT id FROM customer_orders WHERE id = ${id}::uuid FOR UPDATE`; return
  }
}

/** Locks several rows of one table in ascending id order (the order that prevents deadlocks). */
export async function lockRows(tx: Tx, table: LockableTable, ids: string[]): Promise<void> {
  for (const id of [...new Set(ids)].sort()) await lockRow(tx, table, id)
}

function prismaCode(error: unknown): string {
  return error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : ''
}

function targetText(error: unknown): string {
  const meta = error && typeof error === 'object' && 'meta' in error ? (error as { meta?: { target?: unknown } }).meta : undefined
  const t = meta?.target
  return Array.isArray(t) ? t.join(',') : typeof t === 'string' ? t : ''
}

/** A unique key was violated. If `column` is given, only when that column/index is the one involved. */
export function isUniqueViolation(error: unknown, column?: string): boolean {
  if (prismaCode(error) !== 'P2002') return false
  return column ? targetText(error).toLowerCase().includes(column.toLowerCase()) : true
}

/** The database asked us to try again (deadlock or serialization conflict). */
export function isRetryable(error: unknown): boolean {
  const code = prismaCode(error)
  if (code === 'P2034') return true
  const message = error instanceof Error ? error.message : ''
  return /deadlock detected|could not serialize access|40P01|40001/i.test(message)
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs a money-changing transaction.
 *  - waits for locks instead of failing quickly,
 *  - retries a few times if the database reports a deadlock,
 *  - if the same client request key was just processed by a parallel request, returns that first result
 *    (`replay` looks it up) instead of an error.
 */
export async function financialTransaction<T>(
  prisma: PrismaClient,
  work: (tx: Tx) => Promise<T>,
  replay?: () => Promise<T | null>,
  options?: { timeoutMs?: number },
): Promise<T> {
  // Long, many-row work (a whole load arriving) may need more time than one payment: the hosted database is far
  // from the server, so every query is a round trip.
  const timeout = Math.max(env.DB_TRANSACTION_TIMEOUT_MS, options?.timeoutMs ?? 0)
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(work, { maxWait: 10_000, timeout })
    } catch (error) {
      if (isRetryable(error) && attempt < 3) {
        await wait(30 * (attempt + 1) + Math.floor(Math.random() * 40))
        continue
      }
      if (replay && isUniqueViolation(error, 'client_mutation_id')) {
        const first = await replay()
        if (first) return first
      }
      throw error
    }
  }
}
