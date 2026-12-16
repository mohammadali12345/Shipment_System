import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { allDriversMoney, businessDay, getAlerts, startOfBusinessDay } from '../services/analytics/todayService.js'
import { getDriverMoney } from '../services/finance/driverMoney.js'
import { ROLE_PERMISSIONS } from '../auth/permissions.js'

const permissionsForRole = (role: keyof typeof ROLE_PERMISSIONS) => ROLE_PERMISSIONS[role]

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'

describe('startOfBusinessDay (Asia/Beirut)', () => {
  it('is local midnight on an ordinary winter day (UTC+2)', () => {
    expect(startOfBusinessDay(new Date('2026-01-15T10:30:00Z')).toISOString()).toBe('2026-01-14T22:00:00.000Z')
  })
  it('is local midnight on an ordinary summer day (UTC+3)', () => {
    expect(startOfBusinessDay(new Date('2026-07-15T10:30:00Z')).toISOString()).toBe('2026-07-14T21:00:00.000Z')
  })
  it('stays right on the day the clocks go forward and the day they go back', () => {
    // Lebanon: clocks go forward on the last Sunday of March, back on the last Sunday of October.
    for (const at of ['2026-03-29T20:00:00Z', '2026-10-25T20:00:00Z']) {
      const start = startOfBusinessDay(new Date(at))
      expect(businessDay(start)).toBe(businessDay(new Date(at)))
      expect(businessDay(new Date(start.getTime() - 1000))).not.toBe(businessDay(new Date(at)))
    }
  })
  it('just after midnight is still the new day', () => {
    const at = new Date('2026-01-15T22:00:30Z') // 00:00:30 on 16 Jan in Beirut
    expect(startOfBusinessDay(at).toISOString()).toBe('2026-01-15T22:00:00.000Z')
  })
})

describe.skipIf(!runIntegration)('bell alerts on real data', () => {
  const prisma = new PrismaClient()
  afterAll(async () => { await prisma.$disconnect() })

  it('all-drivers money (two queries) matches the per-driver figures', async () => {
    const all = await allDriversMoney(prisma)
    const sample = all.slice(0, 15)
    for (const m of sample) {
      const one = await getDriverMoney(prisma, m.driverId)
      expect(m.cashHeld.toFixed(2)).toBe(one.cashHeld)
      expect(m.shortage.toFixed(2)).toBe(one.shortage)
      expect(m.earningsOwed.toFixed(2)).toBe(one.earningsOwed)
    }
  })

  it('every role gets its alerts without a failed group, and every link is a page path', async () => {
    for (const role of ['OWNER', 'ADMIN', 'FINANCE', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'] as const) {
      const alerts = await getAlerts(prisma, role, permissionsForRole(role))
      expect(alerts.find((a) => a.id === 'alerts-incomplete')).toBeUndefined()
      for (const a of alerts) expect(a.to.startsWith('/')).toBe(true)
    }
    expect(await getAlerts(prisma, 'DRIVER', permissionsForRole('DRIVER'))).toEqual([])
  })
})
