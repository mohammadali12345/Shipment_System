import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Auto-load SEED_PASSWORD from .env.isolated when it is not already set.
// This lets `npx prisma db seed` work without inline env-var passing.
if (!process.env.SEED_PASSWORD) {
  for (const base of [process.cwd(), resolve(process.cwd(), '..')]) {
    const file = resolve(base, '.env.isolated')
    if (!existsSync(file)) continue
    const m = /^SEED_PASSWORD=(.+)$/m.exec(readFileSync(file, 'utf8'))
    if (m?.[1]) { process.env.SEED_PASSWORD = m[1].trim(); break }
  }
}

const prisma = new PrismaClient()

/**
 * The seed ERASES every record and then creates development data and development users.
 * It therefore refuses to run unless the database is named *_test or *_dev, and never in staging or production.
 * The password of the development users must be given in SEED_PASSWORD (there is no default). It is for the isolated
 * test database only and is not used by any real account.
 */

function assertSafeToSeed() {
  const url = process.env.DATABASE_URL ?? ''
  let name = ''
  try {
    name = decodeURIComponent(new URL(url).pathname.replace(/^\//, '')).toLowerCase()
  } catch {
    throw new Error('Seed refused: DATABASE_URL is missing or not readable.')
  }
  if (!/_(test|dev)$/.test(name)) {
    throw new Error(`Seed refused: it erases all data, so it only runs on a database named *_test or *_dev. This one is "${name}".`)
  }
  if (['staging', 'production'].includes((process.env.APP_ENV ?? '').toLowerCase())) {
    throw new Error('Seed refused: not allowed when APP_ENV is staging or production.')
  }
}

async function main() {
  assertSafeToSeed()
  console.log('🌱 Seeding DEVELOPMENT data (not historical client truth)...')

  // Order matters for FK constraints — delete children before parents
  await prisma.auditLog.deleteMany()
  // invoices and invoice_voids have row-level triggers blocking DELETE; TRUNCATE skips row triggers
  await prisma.$executeRaw`TRUNCATE TABLE invoices CASCADE`
  await prisma.customerException.deleteMany()
  await prisma.customerPricingException.deleteMany()
  await prisma.importIssue.deleteMany()
  await prisma.importJob.deleteMany()
  await prisma.importMappingTemplate.deleteMany()
  await prisma.collection.deleteMany()
  await prisma.ledgerEntry.deleteMany()
  await prisma.financialReversal.deleteMany()
  await prisma.settlement.deleteMany()
  await prisma.transfer.deleteMany()
  await prisma.expense.deleteMany()
  await prisma.delivery.deleteMany()
  await prisma.shipment.deleteMany()
  await prisma.receivingLine.deleteMany()
  await prisma.receiving.deleteMany()
  await prisma.merchantOrder.deleteMany()
  await prisma.customerOrder.deleteMany()
  await prisma.load.deleteMany()
  await prisma.cashMovement.deleteMany()
  await prisma.cashCount.deleteMany()
  await prisma.handover.deleteMany()
  await prisma.account.deleteMany()
  await prisma.driverArea.deleteMany()
  await prisma.driver.deleteMany()
  await prisma.employee.deleteMany()
  await prisma.customer.deleteMany()
  await prisma.merchant.deleteMany()
  await prisma.userSession.deleteMany()
  await prisma.user.deleteMany()
  await prisma.pricingRule.deleteMany()
  await prisma.goodsType.deleteMany()
  await prisma.airportPort.deleteMany()
  await prisma.area.deleteMany()
  await prisma.currency.deleteMany()
  await prisma.numberSequence.deleteMany()
  await prisma.appSetting.deleteMany()

  const [usd, lbp, tryCur] = await Promise.all([
    prisma.currency.create({ data: { code: 'USD', name: 'US Dollar', symbol: '$' } }),
    prisma.currency.create({ data: { code: 'LBP', name: 'Lebanese Pound', symbol: 'L.L.' } }),
    prisma.currency.create({ data: { code: 'TRY', name: 'Turkish Lira', symbol: '₺' } }),
  ])

  // Expense categories — originally created by a migration; re-created here so the seed is self-contained.
  await prisma.expenseCategoryDef.createMany({ skipDuplicates: true,
    data: [
      { name: 'International Freight', key: 'INTERNATIONAL_FREIGHT', sortOrder: 0 },
      { name: 'Turkey Trucking',        key: 'TURKEY_TRUCKING',        sortOrder: 10 },
      { name: 'Customs',                key: 'CUSTOMS',                sortOrder: 20 },
      { name: 'Airway Bill',            key: 'AIRWAY_BILL',            sortOrder: 30 },
      { name: 'Driver Cost',            key: 'DRIVER_COST',            sortOrder: 40 },
      { name: 'Packaging',              key: 'PACKAGING',              sortOrder: 50 },
      { name: 'Handling',               key: 'HANDLING',               sortOrder: 60 },
      { name: 'Tape',                   key: 'TAPE',                   sortOrder: 70 },
      { name: 'Warehouse',              key: 'WAREHOUSE',              sortOrder: 80 },
      { name: 'Maintenance',            key: 'MAINTENANCE',            sortOrder: 90 },
      { name: 'Miscellaneous',          key: 'MISCELLANEOUS',          sortOrder: 100 },
      { name: 'Other',                  key: 'OTHER',                  sortOrder: 110 },
    ],
  })

  const areaNames = ['Beirut', 'Dahieh', 'Jounieh', 'Tripoli', 'Saida', 'Zahle', 'Baabda', 'Aley']
  const areas = await Promise.all(areaNames.map((name, i) => prisma.area.create({ data: { name, sortOrder: i } })))
  const areaMap = Object.fromEntries(areas.map((a) => [a.name, a]))

  const goodsTypeNames = ['Textiles', 'Electronics', 'Cosmetics', 'Clothes', 'Shoes', 'General']
  const goodsTypes = await Promise.all(goodsTypeNames.map((name) => prisma.goodsType.create({ data: { name } })))

  await prisma.airportPort.createMany({
    data: [
      { name: 'Istanbul Airport', method: 'AIR' },
      { name: 'Beirut Airport', method: 'AIR' },
      { name: 'Mersin Port', method: 'SEA' },
      { name: 'Tripoli Port', method: 'SEA' },
    ],
  })

  await prisma.pricingRule.createMany({
    data: [
      { method: 'AIR', ratePerKg: '4.50', currencyId: usd.id },
      { method: 'SEA', ratePerKg: '1.20', currencyId: usd.id },
    ],
  })

  const seqDefaults = [
    ['customer', 'C-', 3], ['merchant', 'M-', 3], ['receiving', 'RCV-', 4], ['shipment', 'SHP-', 5],
    ['air_load', 'AIR-', 4], ['sea_load', 'SEA-', 4], ['driver', 'DRV-', 3], ['employee', 'EMP-', 3],
    ['expense', 'EXP-', 4], ['collection', 'COL-', 4], ['ledger', 'LED-', 5], ['delivery', 'DEL-', 4],
    ['CustomerOrder', 'CO-', 4], ['MerchantOrder', 'MO-', 4],
  ] as const
  for (const [entityKey, prefix, padLength] of seqDefaults) {
    await prisma.numberSequence.create({ data: { entityKey, prefix, padLength, lastValue: 0 } })
  }

  async function nextNum(entityKey: string, prefix: string, pad: number) {
    const seq = await prisma.numberSequence.update({
      where: { entityKey },
      data: { lastValue: { increment: 1 } },
    })
    return `${prefix}${String(seq.lastValue).padStart(pad, '0')}`
  }

  const seedPassword = process.env.SEED_PASSWORD
  if (!seedPassword || seedPassword.length < 12) throw new Error('Seed refused: set SEED_PASSWORD (at least 12 characters) for the test accounts. No default password exists.')
  const passwordHash = await argon2.hash(seedPassword)
  const devUsers: Array<{ name: string; email: string; role: string }> = [
    { name: 'Turkey Ops', email: 'turkey@dev.shiperp.local', role: 'TURKEY_OPERATIONS' },
    { name: 'Owner Admin', email: 'owner@dev.shiperp.local', role: 'OWNER' },
    { name: 'System Admin', email: 'admin@dev.shiperp.local', role: 'ADMIN' },
    { name: 'Lebanon Ops', email: 'lebanon@dev.shiperp.local', role: 'LEBANON_OPERATIONS' },
    { name: 'Finance User', email: 'finance@dev.shiperp.local', role: 'FINANCE' },
  ]
  for (const u of devUsers) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { passwordHash },
      create: { name: u.name, email: u.email, passwordHash, role: u.role as never },
    })
  }
  const turkeyOps = await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })

  const customerData = [
    'Ahmad Khoury', 'Sara Haddad', 'Omar Fadel', 'Layla Mansour', 'Karim Nassar',
    'Maya Gemayel', 'Hassan Saad', 'Nour Abou', 'Rami Zein', 'Dina Mourad',
    'Fadi Chamoun', 'Yara Karam', 'Walid Issa', 'Nada Saliba', 'Samir Aoun',
    'Rita Farhat', 'George Njeim', 'Lina Daher', 'Tarek Hamdan', 'Mira Saab',
  ]
  const areaCycle = ['Beirut', 'Jounieh', 'Tripoli', 'Saida', 'Zahle', 'Baabda', 'Dahieh', 'Aley']
  const customers = []
  for (let i = 0; i < customerData.length; i++) {
    const areaName = areaCycle[i % areaCycle.length]
    const code = await nextNum('customer', 'C-', 3)
    const c = await prisma.customer.create({
      data: {
        code,
        name: customerData[i],
        phone: `+961 70${String(100000 + i).slice(-6)}`,
        address: `${areaName}, Lebanon`,
        areaId: areaMap[areaName].id,
        defaultCurrencyId: usd.id,
        status: 'ACTIVE',
      },
    })
    await prisma.account.create({ data: { type: 'CUSTOMER', customerId: c.id, currencyId: usd.id } })
    customers.push(c)
  }

  const merchants = []
  for (const name of ['Laleli Textiles', 'Moda Istanbul', 'Beirut Imports', 'Sea Freight Co', 'Electro Turkey', 'Cosmo Supply', 'Hamra Trading', 'Port Merchants']) {
    const code = await nextNum('merchant', 'M-', 3)
    merchants.push(await prisma.merchant.create({ data: { code, name, status: 'ACTIVE' } }))
  }

  const drivers = []
  for (const [idx, name] of ['Karim Driver', 'Hassan Driver', 'Ali Driver', 'Samir Driver', 'Fadi Driver', 'Nader Driver', 'Rami Driver', 'Youssef Driver'].entries()) {
    const code = await nextNum('driver', 'DRV-', 3)
    const driver = await prisma.driver.create({ data: { code, name, phone: '+961 70 000 000', status: 'ACTIVE' } })
    await prisma.driverArea.create({ data: { driverId: driver.id, areaId: areas[idx % areas.length].id } })
    await prisma.account.create({ data: { type: 'DRIVER', driverId: driver.id, currencyId: usd.id } })
    drivers.push(driver)
  }

  await prisma.user.upsert({
    where: { email: 'driver@dev.shiperp.local' },
    update: { passwordHash },
    create: {
      name: 'Driver User',
      email: 'driver@dev.shiperp.local',
      passwordHash,
      role: 'DRIVER',
      driverId: drivers[0].id,
    },
  })

  for (let i = 0; i < 5; i++) {
    const code = await nextNum('employee', 'EMP-', 3)
    const emp = await prisma.employee.create({
      data: { code, name: `Employee ${i + 1}`, phone: '+961 71 000 000', roleTitle: 'Staff', status: 'ACTIVE' },
    })
    await prisma.account.create({ data: { type: 'EMPLOYEE', employeeId: emp.id, currencyId: usd.id } })
  }

  const shipments = []
  const customerParcelSeqMap = new Map<string, number>()
  for (let i = 0; i < 25; i++) {
    const customer = customers[i % customers.length]
    const merchant = merchants[i % merchants.length]
    const receivingNumber = await nextNum('receiving', 'RCV-', 4)
    const weight = (10 + i * 2.5).toFixed(3)
    const customerSeq = (customerParcelSeqMap.get(customer.id) ?? 0) + 1
    customerParcelSeqMap.set(customer.id, customerSeq)
    const receiving = await prisma.receiving.create({
      data: {
        receivingNumber,
        customerId: customer.id,
        merchantId: merchant.id,
        goodsTypeId: goodsTypes[i % goodsTypes.length].id,
        description: `Dev seed receiving ${i + 1}`,
        parcels: 2 + (i % 5),
        pieces: 5 + (i % 10),
        weightKg: weight,
        goodsInvoiceValue: (100 + i * 25).toFixed(2),
        goodsCurrencyId: i % 7 === 0 ? tryCur.id : usd.id,
        goodsPaymentStatus: i % 3 === 0 ? 'PAID' : 'UNPAID',
        receivedAt: new Date(Date.now() - i * 86400000),
        status: 'RECEIVED',
        createdById: turkeyOps.id,
        customerParcelSeq: customerSeq,
      },
    })

    // Every receiving must have at least one receiving_line (Item 7 invariant).
    const receivingLine = await prisma.receivingLine.create({
      data: {
        receivingId: receiving.id,
        customerId: receiving.customerId,
        goodsTypeId: receiving.goodsTypeId,
        pieces: receiving.pieces,
        weightKg: receiving.weightKg,
        goodsInvoiceValue: receiving.goodsInvoiceValue ?? '0.00',
        goodsCurrencyId: receiving.goodsCurrencyId,
        sortOrder: 0,
      },
    })

    if (i < 20) {
      const shipmentNumber = await nextNum('shipment', 'SHP-', 5)
      const w = Number(weight)
      const base = (w * 4.5).toFixed(2)
      const shipment = await prisma.shipment.create({
        data: {
          shipmentNumber,
          receivingId: receiving.id,
          receivingLineId: receivingLine.id,
          customerId: customer.id,
          merchantId: merchant.id,
          method: i % 4 === 0 ? 'SEA' : 'AIR',
          goodsTypeId: receiving.goodsTypeId,
          description: receiving.description,
          parcels: receiving.parcels,
          pieces: receiving.pieces,
          weightKg: weight,
          goodsValue: receiving.goodsInvoiceValue,
          goodsCurrencyId: receiving.goodsCurrencyId,
          shippingRatePerKg: '4.50',
          baseShippingCharge: base,
          finalShippingCharge: base,
          shippingCurrencyId: usd.id,
          status: 'WAITING_FOR_LOAD',
          receivedAt: receiving.receivedAt,
          createdById: turkeyOps.id,
          customerNameSnapshot: customer.name,
          customerCodeSnapshot: customer.code,
        },
      })
      shipments.push(shipment)
      await prisma.receiving.update({ where: { id: receiving.id }, data: { status: 'SHIPMENT_CREATED' } })
    }
  }

  for (let i = 0; i < 5; i++) {
    const method = i % 2 === 0 ? 'AIR' : 'SEA'
    const loadNumber = await nextNum(method === 'AIR' ? 'air_load' : 'sea_load', method === 'AIR' ? 'AIR-' : 'SEA-', 4)
    const load = await prisma.load.create({
      data: {
        loadNumber,
        method,
        origin: method === 'AIR' ? 'Istanbul' : 'Mersin',
        destination: 'Beirut',
        status: i < 2 ? 'ARRIVED' : 'ON_THE_WAY',
        capacityKg: '5000',
        createdById: turkeyOps.id,
      },
    })
    for (const s of shipments.slice(i * 4, i * 4 + 4)) {
      await prisma.shipment.update({ where: { id: s.id }, data: { loadId: load.id, status: i < 2 ? 'ARRIVED' : 'ON_THE_WAY' } })
    }
  }

  const lebanonOps = await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })
  const financeUser = await prisma.user.findUniqueOrThrow({ where: { email: 'finance@dev.shiperp.local' } })

  const { processLoadArrival } = await import('../server/src/services/operations/loadService.js')
  const { recordCollection, createLedgerEntry, getAccountBalance } = await import('../server/src/services/finance/ledger.js')
  const { nextNumber } = await import('../server/src/services/numberSequence.js')

  const arrivedLoads = await prisma.load.findMany({ where: { status: 'ARRIVED' } })
  for (const load of arrivedLoads) {
    await processLoadArrival(prisma, load.id, lebanonOps.id, `seed-arrival-${load.id}`)
  }

  let deliveries = await prisma.delivery.findMany({ orderBy: { createdAt: 'asc' } })

  for (let i = 0; i < deliveries.length; i++) {
    const delivery = deliveries[i]
    const driver = drivers[i % drivers.length]
    if (i < 6) {
      await prisma.delivery.update({
        where: { id: delivery.id },
        data: {
          driverId: driver.id,
          deliveryStatus: i < 3 ? 'OUT_FOR_DELIVERY' : 'ASSIGNED',
          assignedAt: new Date(Date.now() - 86400000),
          outForDeliveryAt: i < 3 ? new Date() : undefined,
        },
      })
    }
  }

  deliveries = await prisma.delivery.findMany({ where: { driverId: { not: null } }, orderBy: { createdAt: 'asc' } })

  for (let i = 0; i < Math.min(4, deliveries.length); i++) {
    const d = deliveries[i]
    const due = Number(d.amountDue.toString())
    if (i === 0) {
      const half = (due * 0.5).toFixed(2)
      await recordCollection(prisma, {
        deliveryId: d.id,
        amount: half,
        paymentMethod: 'CASH',
        createdById: lebanonOps.id,
        clientMutationId: `seed-col-partial-${d.id}`,
      })
      await recordCollection(prisma, {
        deliveryId: d.id,
        amount: (due - Number(half)).toFixed(2),
        paymentMethod: 'CASH',
        createdById: lebanonOps.id,
        clientMutationId: `seed-col-remaining-${d.id}`,
      })
      await prisma.delivery.update({
        where: { id: d.id },
        data: { deliveryStatus: 'DELIVERED', deliveredAt: new Date(), paymentStatus: 'PAID' },
      })
    } else if (i === 1) {
      await recordCollection(prisma, {
        deliveryId: d.id,
        amount: due.toFixed(2),
        paymentMethod: 'CASH',
        createdById: lebanonOps.id,
        clientMutationId: `seed-col-full-${d.id}`,
      })
      await prisma.delivery.update({
        where: { id: d.id },
        data: { deliveryStatus: 'DELIVERED', deliveredAt: new Date() },
      })
    } else if (i === 2) {
      await recordCollection(prisma, {
        deliveryId: d.id,
        amount: (due * 0.3).toFixed(2),
        paymentMethod: 'CASH',
        createdById: lebanonOps.id,
        clientMutationId: `seed-col-partial2-${d.id}`,
      })
    }
  }

  const seededLoads = await prisma.load.findMany()
  for (let i = 0; i < 3; i++) {
    const expenseNumber = await nextNumber(prisma, 'expense', 'EXP-', 4)
    await prisma.expense.create({
      data: {
        expenseNumber,
        category: i === 0 ? 'INTERNATIONAL_FREIGHT' : i === 1 ? 'DRIVER_COST' : 'WAREHOUSE',
        loadId: seededLoads[i]?.id,
        amount: (150 + i * 50).toFixed(2),
        currencyId: usd.id,
        expenseDate: new Date(),
        description: `Dev seed expense ${i + 1}`,
        createdById: financeUser.id,
      },
    })
  }

  const employee = await prisma.employee.findFirst()
  const empAccount = employee
    ? await prisma.account.findFirst({ where: { employeeId: employee.id } })
    : null
  if (empAccount) {
    await createLedgerEntry(prisma, {
      accountId: empAccount.id,
      type: 'ADVANCE',
      referenceType: 'MANUAL',
      description: 'Dev seed employee advance',
      debit: '500.00',
      credit: 0,
      currencyId: usd.id,
      occurredAt: new Date(),
      createdById: financeUser.id,
      clientMutationId: 'seed-advance-1',
    })
    await createLedgerEntry(prisma, {
      accountId: empAccount.id,
      type: 'REPAYMENT',
      referenceType: 'MANUAL',
      description: 'Dev seed employee repayment',
      debit: 0,
      credit: '200.00',
      currencyId: usd.id,
      occurredAt: new Date(),
      createdById: financeUser.id,
      clientMutationId: 'seed-repayment-1',
    })
  }

  const cashUsd = await prisma.account.create({
    data: { type: 'INTERNAL', currencyId: usd.id, label: 'Turkey Cashbox (USD)' },
  })
  const cashUsd2 = await prisma.account.create({
    data: { type: 'INTERNAL', currencyId: usd.id, label: 'Lebanon Cashbox (USD)' },
  })

  await prisma.$transaction(async (tx) => {
    const transferNumber = await nextNumber(tx, 'transfer', 'TRF-', 4)
    const transfer = await tx.transfer.create({
      data: {
        transferNumber,
        fromAccountId: cashUsd.id,
        toAccountId: cashUsd2.id,
        amount: '1000.00',
        currencyId: usd.id,
        transferredAt: new Date(),
        createdById: financeUser.id,
        notes: 'Dev seed transfer',
        receivedAmount: '1000.00',
        clientMutationId: 'seed-transfer-1',
      },
    })
    await createLedgerEntry(tx, {
      accountId: cashUsd.id,
      type: 'TRANSFER',
      referenceType: 'TRANSFER',
      referenceId: transfer.id,
      description: 'Transfer out',
      debit: 0,
      credit: '1000.00',
      currencyId: usd.id,
      occurredAt: new Date(),
      createdById: financeUser.id,
    })
    await createLedgerEntry(tx, {
      accountId: cashUsd2.id,
      type: 'TRANSFER',
      referenceType: 'TRANSFER',
      referenceId: transfer.id,
      description: 'Transfer in',
      debit: '1000.00',
      credit: 0,
      currencyId: usd.id,
      occurredAt: new Date(),
      createdById: financeUser.id,
    })
  })

  const customerAccount = await prisma.account.findFirst({
    where: { type: 'CUSTOMER', ledgerEntries: { some: {} } },
  })
  if (customerAccount) {
    const balance = await getAccountBalance(prisma, customerAccount.id)
    const settlementNumber = await nextNumber(prisma, 'settlement', 'SET-', 4)
    await prisma.settlement.create({
      data: {
        settlementNumber,
        accountId: customerAccount.id,
        systemBalance: balance.balance.toString(),
        submittedAmount: balance.balance.toString(),
        difference: '0',
        currencyId: customerAccount.currencyId,
        status: 'MATCHED',
        settledAt: new Date(),
        createdById: financeUser.id,
        notes: 'Dev seed settlement',
        clientMutationId: 'seed-settlement-1',
      },
    })
  }

  console.log('✅ Development seed complete')
  console.log('Development users (password: from SEED_PASSWORD, or the test-only default for *_test databases):')
  console.log('  owner@dev.shiperp.local, admin@dev.shiperp.local, turkey@dev.shiperp.local')
  console.log('  lebanon@dev.shiperp.local, finance@dev.shiperp.local, driver@dev.shiperp.local')
}

main().catch(console.error).finally(() => prisma.$disconnect())
