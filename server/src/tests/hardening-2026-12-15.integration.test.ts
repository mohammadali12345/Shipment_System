import { describe, it, expect, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyRequest } from 'fastify'
import { clientIp } from '../middleware/clientIp.js'

const SECRET = 'a-proxy-secret-of-enough-length-123'
const fake = (headers: Record<string, string>, ip = '10.9.9.9') =>
  ({ headers, ip, socket: { remoteAddress: ip } }) as unknown as FastifyRequest

describe('visitor address behind the hosting proxy', () => {
  it('believes X-Client-IP only with the shared secret', () => {
    expect(clientIp(fake({ 'x-proxy-secret': SECRET, 'x-client-ip': '203.0.113.7' }), SECRET)).toBe('203.0.113.7')
    expect(clientIp(fake({ 'x-proxy-secret': 'wrong-secret-of-the-same-size-1234', 'x-client-ip': '203.0.113.7' }), SECRET)).toBe('10.9.9.9')
    expect(clientIp(fake({ 'x-client-ip': '203.0.113.7', 'x-forwarded-for': '1.2.3.4' }), SECRET)).not.toBe('203.0.113.7')
    expect(clientIp(fake({ 'x-proxy-secret': SECRET, 'x-client-ip': 'not-an-address' }), SECRET)).toBe('10.9.9.9')
  })

  it('a made-up X-Forwarded-For never becomes the address when a secret is configured', () => {
    expect(clientIp(fake({ 'x-forwarded-for': '6.6.6.6' }), SECRET)).not.toBe('6.6.6.6')
  })

  it('without a secret keeps the server framework answer (local computer, tests)', () => {
    expect(clientIp(fake({ 'x-client-ip': '203.0.113.7' }), undefined)).toBe('10.9.9.9')
  })
})

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
afterAll(async () => prisma.$disconnect())

describe.skipIf(!runIntegration)('money entries and the audit trail are permanent (database triggers)', () => {
  it('refuses to change or delete a ledger entry, but lets a reversal be linked', async () => {
    const entry = await prisma.ledgerEntry.findFirst({ where: { reversalId: null } })
    if (!entry) return
    await expect(prisma.ledgerEntry.update({ where: { id: entry.id }, data: { description: 'changed' } })).rejects.toThrow(/cannot be changed/)
    await expect(prisma.ledgerEntry.update({ where: { id: entry.id }, data: { debit: 1 } })).rejects.toThrow(/cannot be changed/)
    await expect(prisma.ledgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/cannot be deleted/)
    // The one change the system makes itself: linking/unlinking the reversal. Done inside a transaction that is undone.
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`UPDATE ledger_entries SET reversal_id = NULL WHERE id = ${entry.id}::uuid`
        throw new Error('undo')
      }),
    ).rejects.toThrow('undo')
  })

  it('refuses to change or delete an audit record', async () => {
    const row = await prisma.auditLog.findFirst()
    if (!row) return
    await expect(prisma.auditLog.update({ where: { id: row.id }, data: { entityType: 'x' } })).rejects.toThrow(/audit trail/)
    await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/audit trail/)
  })

  it('planned maintenance can switch the guard off for one transaction only', async () => {
    const row = await prisma.auditLog.findFirst()
    if (!row) return
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('ship_erp.maintenance', 'on', true)`
        await tx.auditLog.update({ where: { id: row.id }, data: { entityType: row.entityType } })
        throw new Error('undo')
      }),
    ).rejects.toThrow('undo')
    await expect(prisma.auditLog.update({ where: { id: row.id }, data: { entityType: 'x' } })).rejects.toThrow(/audit trail/)
  })
})
