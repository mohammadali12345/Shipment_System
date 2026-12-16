import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'
import { buildApp } from '../app.js'
import type { FastifyInstance } from 'fastify'
import { nextNumber } from '../services/numberSequence.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()

describe.skipIf(!runIntegration)('users, permissions, numbering', () => {
  let app: FastifyInstance
  let ownerToken: string

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    await prisma.$connect()
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'owner@dev.shiperp.local', password: TEST_PASSWORD },
    })
    ownerToken = (login.json() as { token: string }).token
  })

  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })

  it('prefix change affects future numbers only', async () => {
    const seq = await prisma.numberSequence.findUniqueOrThrow({ where: { entityKey: 'shipment' } })
    const beforeLast = seq.lastValue
    const oldNumber = await prisma.$transaction((tx) => nextNumber(tx, 'shipment', 'SHP-', 5))

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/settings/number-sequences/${seq.id}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { prefix: 'SHIP-' },
    })
    expect(patch.statusCode).toBe(200)

    const newNumber = await prisma.$transaction((tx) => nextNumber(tx, 'shipment', 'SHP-', 5))
    expect(oldNumber.startsWith('SHP-')).toBe(true)
    expect(newNumber.startsWith('SHIP-')).toBe(true)
    expect(parseInt(newNumber.replace(/\D/g, ''), 10)).toBeGreaterThan(parseInt(oldNumber.replace(/\D/g, ''), 10))

    await prisma.numberSequence.update({
      where: { id: seq.id },
      data: { prefix: seq.prefix, lastValue: beforeLast + 2 },
    })
  })

  it('custom turkey user denied accounts API', async () => {
    const email = `turkey.custom.${Date.now()}@dev.shiperp.local`
    const hash = await argon2.hash('TestPass123!')
    const user = await prisma.user.create({
      data: {
        name: 'Custom Turkey',
        email,
        passwordHash: hash,
        role: 'TURKEY_OPERATIONS',
        permissionDenies: ['accounts:read', 'finance:sensitive', 'settings:read'],
      },
    })
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'TestPass123!' },
    })
    expect(login.statusCode).toBe(200)
    const token = (login.json() as { token: string }).token
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${token}` } })
    const meBody = me.json() as { permissions: string[] }
    expect(meBody.permissions.includes('accounts:read')).toBe(false)

    const accounts = await app.inject({
      method: 'GET',
      url: '/api/accounts?page=1&pageSize=5',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(accounts.statusCode).toBe(403)

    // The audit trail is permanent (database trigger); test clean-up switches the guard off for this transaction.
    await prisma.$transaction([prisma.$executeRaw`SELECT set_config('ship_erp.maintenance', 'on', true)`, prisma.user.delete({ where: { id: user.id } })])
  })
})
