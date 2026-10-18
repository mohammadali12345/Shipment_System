import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../.env') })
const prisma = new PrismaClient()

async function main() {
  const areas = await prisma.area.count()
  const goods = await prisma.goodsType.count()
  const ports = await prisma.airportPort.count()
  const currencies = await prisma.currency.count()
  const settings = await prisma.appSetting.count()
  const pricing = await prisma.pricingRule.count()
  const templates = await prisma.importMappingTemplate.count()
  const users = await prisma.user.findMany({ select: { email: true, role: true, active: true }, orderBy: { email: 'asc' } })
  const internals = await prisma.account.findMany({
    where: { type: 'INTERNAL' },
    include: { _count: { select: { ledgerEntries: true } } },
  })
  const driver = await prisma.driver.findFirst({
    include: {
      user: { select: { email: true } },
      account: { include: { _count: { select: { ledgerEntries: true } } } },
    },
  })
  const ledgerTotal = await prisma.ledgerEntry.count()
  const seq = await prisma.numberSequence.findMany({ orderBy: { entityKey: 'asc' } })

  console.log(JSON.stringify({
    master: { areas, goods, ports, currencies, settings, pricing, importTemplates: templates },
    users,
    operational: {
      customers: await prisma.customer.count(),
      receivings: await prisma.receiving.count(),
      shipments: await prisma.shipment.count(),
      loads: await prisma.load.count(),
      deliveries: await prisma.delivery.count(),
      collections: await prisma.collection.count(),
      expenses: await prisma.expense.count(),
    },
    finance: { ledgerTotal, internalAccounts: internals.map((a) => ({ label: a.label, ledgerEntries: a._count.ledgerEntries })) },
    driver: driver
      ? { code: driver.code, name: driver.name, login: driver.user?.email, ledgerEntries: driver.account?._count.ledgerEntries ?? 0 }
      : null,
    nextNumbers: Object.fromEntries(seq.map((s) => [s.entityKey, `${s.prefix}${String(s.lastValue + 1).padStart(s.padLength, '0')}`])),
  }, null, 2))
}

main().finally(() => prisma.$disconnect())
