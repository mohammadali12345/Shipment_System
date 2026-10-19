import { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'
import { assertStagingDatabase, randomPassword } from './stagingSupport.js'

// A far database needs more than Prisma's default 5 seconds for one transaction (set DB_TRANSACTION_TIMEOUT_MS), and a
// hosted connection pooler refuses a crowd of connections: this script uses only a few.
function smallPoolUrl(): string | undefined {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    u.searchParams.set('connection_limit', '3')
    u.searchParams.set('pool_timeout', '60')
    u.searchParams.set('connect_timeout', '30')
    return u.toString()
  } catch {
    return undefined
  }
}
const prisma = new PrismaClient({
  datasources: { db: { url: smallPoolUrl() } },
  transactionOptions: { maxWait: 30_000, timeout: Number(process.env.DB_TRANSACTION_TIMEOUT_MS ?? 30_000) },
})

/**
 * Staging demo data: a believable set of SAMPLE records so the owner can test every screen in one week.
 *
 *  - Everything is created through the same services the application uses (ledger, locks, rules), so every balance,
 *    invoice and report is consistent by construction. Nothing is inserted behind the rules' back.
 *  - Every name and description says "(Demo)": it can never be mistaken for real business data.
 *  - It refuses to run unless the database is confirmed as the staging one (see stagingSupport.ts), and it refuses to
 *    run when customers already exist (use the reset procedure first).
 *  - Run `seed-staging.ts` first (reference data and the test accounts).
 *  - It also creates the test Driver account, linked to a demo driver, with a new random password (printed once).
 */

const DAY = 86_400_000
const daysAgo = (n: number) => new Date(Date.now() - n * DAY)

async function main() {
  assertStagingDatabase('Staging demo data')

  // The services read the environment settings when they are loaded, so they are loaded only after the guard above.
  const { createCustomer } = await import('../server/src/services/master/customerService.js')
  const { createMerchant } = await import('../server/src/services/master/merchantService.js')
  const { createDriver } = await import('../server/src/services/master/driverService.js')
  const { createEmployee } = await import('../server/src/services/master/employeeService.js')
  const { createReceiving, createShipmentFromReceiving } = await import('../server/src/services/operations/receivingService.js')
  const { createLoad, assignShipmentsToLoad } = await import('../server/src/services/operations/shipmentLoadService.js')
  const { processLoadArrival, updateLoadStatus } = await import('../server/src/services/operations/loadService.js')
  const { bulkAssignDriver, updateDeliveryStatus } = await import('../server/src/services/operations/deliveryService.js')
  const { confirmGoodsPayment } = await import('../server/src/services/finance/goodsService.js')
  const { recordCollection, getAccountBalance } = await import('../server/src/services/finance/ledger.js')
  const { recordHandover } = await import('../server/src/services/finance/driverFinance.js')
  const { getDriverMoney } = await import('../server/src/services/finance/driverMoney.js')
  const { recordPayment, recordAdvance, recordRepayment, createTransfer, createExpense } = await import('../server/src/services/finance/financeService.js')
  const { recordCashMovement, recordCashCount } = await import('../server/src/services/finance/cashControlService.js')
  const { reverseEvent } = await import('../server/src/services/finance/reversalService.js')
  const { issueInvoice } = await import('../server/src/services/documents/invoiceService.js')

  const need = async (role: 'OWNER' | 'ADMIN' | 'TURKEY_OPERATIONS' | 'LEBANON_OPERATIONS' | 'FINANCE') => {
    const u = await prisma.user.findFirst({ where: { role }, orderBy: { createdAt: 'asc' } })
    if (!u) throw new Error(`No ${role} account found. Run the staging seed first.`)
    return u.id
  }
  const [owner, admin, turkey, lebanon, finance] = await Promise.all([need('OWNER'), need('ADMIN'), need('TURKEY_OPERATIONS'), need('LEBANON_OPERATIONS'), need('FINANCE')])
  const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
  const areas = await prisma.area.findMany({ orderBy: { sortOrder: 'asc' } })
  const goodsTypes = await prisma.goodsType.findMany({ orderBy: { name: 'asc' } })
  const gt = (name: string) => goodsTypes.find((g) => g.name === name)?.id ?? goodsTypes[0].id
  const turkeyBox = await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', label: { contains: 'Turkey' } } })
  const lebanonBox = await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', label: { contains: 'Lebanon' } } })
  const bal = async (accountId: string) => (await getAccountBalance(prisma, accountId)).balance.toFixed(2)
  const tag = 'demo-seed'
  // Every step is recorded in app_settings when it is done: if the run is interrupted (a far database can drop a
  // connection), running it again continues where it stopped and never repeats or deletes anything.
  const once = async (key: string, work: () => Promise<unknown>) => {
    const settingKey = `demo_seed:${key}`
    if (await prisma.appSetting.findUnique({ where: { key: settingKey } })) return
    await work()
    await prisma.appSetting.upsert({ where: { key: settingKey }, create: { key: settingKey, value: { done: new Date().toISOString() } }, update: {} })
  }
  let driverPassword = ''
  let driverEmail = ''

  await once('A-setup', async () => {
    // ── Cash on day one ───────────────────────────────────────────────────────────
    // (A cashbox can have only one opening balance: if an earlier, interrupted run already made it, it is kept as it is.)
    for (const [box, amount, key] of [[turkeyBox, '25000.00', 'tr'], [lebanonBox, '8000.00', 'lb']] as const) {
      if (!(await prisma.cashMovement.findFirst({ where: { accountId: box.id, kind: 'OPENING_BALANCE', reversedAt: null } }))) {
        await recordCashMovement(prisma, { kind: 'OPENING_BALANCE', accountId: box.id, amount, reason: 'Demo opening balance (sample data)', createdById: admin, clientMutationId: `${tag}-open-${key}` })
      }
    }

    // ── People ────────────────────────────────────────────────────────────────────
    const customerRows: Array<[string, number, { air?: string; sea?: string; rule?: 'PAY_LATER'; limit?: string }?]> = [
      ['Layla Mansour', 0], ['Karim Nassar', 1, { sea: '1.10' }], ['Maya Gemayel', 2], ['Hassan Saad', 3, { air: '4.20' }],
      ['Nour Abou Jaoude', 4], ['Rami Zein', 5], ['Dina Mourad', 6, { rule: 'PAY_LATER', limit: '3000.00' }], ['Fadi Chamoun', 7],
      ['Yara Karam', 0], ['Walid Issa', 1], ['Nada Saliba', 2], ['Samir Aoun', 3],
    ]
    const customers = []
    for (const [i, [name, areaIdx, extra]] of customerRows.entries()) {
      customers.push(await createCustomer(prisma, {
        name: `${name} (Demo)`, phone: `+961 70 000 ${String(100 + i)}`, address: `${areas[areaIdx % areas.length].name}, Lebanon (sample address)`,
        areaId: areas[areaIdx % areas.length].id, airShippingRatePerKg: extra?.air, seaShippingRatePerKg: extra?.sea,
        paymentRule: extra?.rule, creditLimit: extra?.limit, canManageRules: true, userId: owner, clientMutationId: `${tag}-cust-${i}`,
      }))
    }
    const merchants = []
    for (const [i, name] of ['Laleli Textiles', 'Moda Istanbul', 'Anadolu Electronics', 'Cosmo Supply', 'Bosphorus Trading'].entries()) {
      const label = `${name} (Demo)`
      merchants.push((await prisma.merchant.findFirst({ where: { name: label } })) ?? (await createMerchant(prisma, { name: label, phone: `+90 212 000 ${String(10 + i)}`, merchantType: 'MERCHANT', userId: owner })))
    }
    const drivers = []
    for (const [i, name] of ['Karim Driver', 'Hassan Driver', 'Samir Driver', 'Fadi Driver'].entries()) {
      drivers.push(await createDriver(prisma, { name: `${name} (Demo)`, phone: `+961 71 000 ${String(20 + i)}`, areaIds: [areas[i % areas.length].id, areas[(i + 1) % areas.length].id], defaultDeliveryEarning: '12.00', userId: owner }))
    }
    const employees = []
    for (const [i, [name, title]] of ([['Employee One', 'Warehouse'], ['Employee Two', 'Accounts'], ['Employee Three', 'Customer service'], ['Employee Four', 'Packing']] as const).entries()) {
      employees.push(await createEmployee(prisma, { name: `${name} (Demo)`, phone: `+961 71 000 ${String(30 + i)}`, roleTitle: title, userId: owner }))
    }

    // The test Driver account (linked to the first demo driver), with its own random password shown once at the end.
    driverPassword = randomPassword()
    const domain = (process.env.STAGING_EMAIL_DOMAIN ?? 'staging.shiperp.test').trim()
    driverEmail = `driver@${domain}`
    if (!(await prisma.user.findUnique({ where: { email: driverEmail } }))) {
      await prisma.user.create({ data: { name: 'Driver (staging)', email: driverEmail, role: 'DRIVER', driverId: drivers[0].id, passwordHash: await argon2.hash(driverPassword), mustChangePassword: true } })
    }

    // ── Goods received in Turkey and shipments ─────────────────────────────────────
    // [customer, merchant, goods type, parcels, pieces, kg, goods value, method, goods money, has shipment]
    type Funding = 'direct' | 'full' | 'full-paid' | 'partial' | 'none'
    const plan: Array<[number, number, string, number, number, string, string, 'AIR' | 'SEA', Funding, boolean]> = [
      [0, 0, 'Textiles', 4, 80, '38.500', '1200.00', 'SEA', 'full-paid', true],
      [1, 1, 'Clothes', 3, 60, '27.250', '800.00', 'SEA', 'direct', true],
      [2, 2, 'Electronics', 2, 8, '14.000', '2100.00', 'SEA', 'full', true],
      [3, 3, 'Cosmetics', 2, 40, '9.500', '450.00', 'SEA', 'partial', true],
      [4, 4, 'Shoes', 5, 100, '52.000', '1500.00', 'SEA', 'direct', true],
      [5, 0, 'Textiles', 3, 50, '21.000', '900.00', 'AIR', 'full-paid', true],
      [6, 2, 'Electronics', 1, 4, '6.250', '1800.00', 'AIR', 'full', true],
      [7, 1, 'Clothes', 2, 30, '12.750', '600.00', 'AIR', 'direct', true],
      [8, 3, 'Cosmetics', 1, 25, '5.000', '350.00', 'AIR', 'partial', true],
      [9, 4, 'Shoes', 3, 45, '18.000', '700.00', 'AIR', 'direct', true],
      [10, 0, 'Textiles', 4, 70, '33.000', '1100.00', 'AIR', 'full', true],
      [11, 2, 'General', 2, 12, '10.500', '500.00', 'AIR', 'direct', true],
      [0, 1, 'Clothes', 3, 55, '24.000', '650.00', 'SEA', 'direct', true],
      [2, 3, 'Cosmetics', 2, 35, '8.000', '300.00', 'SEA', 'full', true],
      [4, 0, 'Textiles', 2, 40, '17.500', '550.00', 'SEA', 'none', true],
      [6, 4, 'Shoes', 2, 30, '13.000', '480.00', 'AIR', 'none', true],
      [9, 2, 'Electronics', 1, 3, '4.500', '950.00', 'AIR', 'none', false],
      [3, 1, 'Clothes', 2, 28, '11.000', '420.00', 'AIR', 'none', false],
    ]
    const receivings = []
    const shipments: Array<Awaited<ReturnType<typeof createShipmentFromReceiving>> | null> = []
    for (const [i, [c, m, goods, parcels, pieces, kg, value, method, funding, ship]] of plan.entries()) {
      const receiving = await createReceiving(prisma, {
        customerId: customers[c].id, merchantId: merchants[m].id, goodsTypeId: gt(goods), description: `${goods} (Demo sample goods)`,
        parcels, pieces, weightKg: kg, goodsInvoiceValue: value, goodsCurrencyId: usd.id, receivedAt: daysAgo(16 - Math.floor(i / 2)),
        createdById: turkey, clientMutationId: `${tag}-rcv-${i}`,
      })
      receivings.push(receiving)
      if (funding === 'direct') await confirmGoodsPayment(prisma, receiving.id, { responsibility: 'CUSTOMER_DIRECT', createdById: owner })
      if (funding === 'full') await confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '1', createdById: owner })
      if (funding === 'full-paid') await confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '1', companyPaidNow: value, cashboxAccountId: turkeyBox.id, createdById: owner })
      if (funding === 'partial') {
        const funded = (Number(value) * 0.6).toFixed(2)
        await confirmGoodsPayment(prisma, receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: funded, commissionPercent: '1', companyPaidNow: funded, cashboxAccountId: turkeyBox.id, createdById: owner })
      }
      shipments.push(ship ? await createShipmentFromReceiving(prisma, receiving.id, { method, shippingCurrencyId: usd.id, createdById: turkey, clientMutationId: `${tag}-shp-${i}` }) : null)
    }
    const ship = (i: number) => shipments[i]!

    // ── Loads ─────────────────────────────────────────────────────────────────────
    const load = (method: 'AIR' | 'SEA', n: number, origin: string, dest: string, eta: number) =>
      createLoad(prisma, { method, origin, destination: dest, capacityKg: method === 'AIR' ? '3000' : '20000', estimatedArrivalDate: daysAgo(-eta), notes: `Demo load ${n} (sample)`, createdById: turkey, clientMutationId: `${tag}-load-${n}` })
    const load1 = await load('SEA', 1, 'Mersin', 'Beirut', -6) // arrived earlier
    const load2 = await load('AIR', 2, 'Istanbul', 'Beirut', -3)
    const load3 = await load('AIR', 3, 'Istanbul', 'Beirut', 2)
    const load4 = await load('SEA', 4, 'Mersin', 'Beirut', 12)
    const groups: Array<[typeof load1, number[]]> = [[load1, [0, 1, 2, 3, 4]], [load2, [5, 6, 7, 8]], [load3, [9, 10, 11]], [load4, [12, 13]]]
    for (const [l, idx] of groups) await assignShipmentsToLoad(prisma, { shipmentIds: idx.map((i) => ship(i).id), loadId: l.id, userId: turkey })
    for (const l of [load1, load2, load3]) for (const s of ['LOADING', 'ON_THE_WAY'] as const) await updateLoadStatus(prisma, l.id, s, turkey)
    await updateLoadStatus(prisma, load4.id, 'LOADING', turkey)
    for (const l of [load1, load2]) {
      await updateLoadStatus(prisma, l.id, 'ARRIVED', lebanon)
      await processLoadArrival(prisma, l.id, lebanon, `${tag}-arr-${l.id}`)
      await updateLoadStatus(prisma, l.id, 'UNLOADING', lebanon)
      await updateLoadStatus(prisma, l.id, 'READY_FOR_DELIVERY', lebanon)
    }
  })

  // The people, goods, shipments and loads made above (or by an earlier, interrupted run), found again by their sample names.
  const customers = await prisma.customer.findMany({ where: { name: { endsWith: '(Demo)' } }, orderBy: { code: 'asc' } })
  const merchantNames = ['Laleli Textiles', 'Moda Istanbul', 'Anadolu Electronics', 'Cosmo Supply', 'Bosphorus Trading']
  const merchants = await Promise.all(merchantNames.map((n) => prisma.merchant.findFirstOrThrow({ where: { name: `${n} (Demo)` } })))
  const driverNames = ['Karim Driver', 'Hassan Driver', 'Samir Driver', 'Fadi Driver']
  const drivers = await Promise.all(driverNames.map((n) => prisma.driver.findFirstOrThrow({ where: { name: `${n} (Demo)` } })))
  const employeeNames = ['Employee One', 'Employee Two', 'Employee Three', 'Employee Four']
  const employees = await Promise.all(employeeNames.map((n) => prisma.employee.findFirstOrThrow({ where: { name: `${n} (Demo)` } })))
  const receivingRows = await prisma.receiving.findMany({ where: { description: { endsWith: '(Demo sample goods)' } }, orderBy: { receivingNumber: 'asc' } })
  const shipmentRows = await Promise.all(receivingRows.slice(0, 16).map((r) => prisma.shipment.findFirstOrThrow({ where: { receivingId: r.id } })))
  const ship = (i: number) => shipmentRows[i]
  const load1 = await prisma.load.findFirstOrThrow({ where: { notes: 'Demo load 1 (sample)' } })
  const load2 = await prisma.load.findFirstOrThrow({ where: { notes: 'Demo load 2 (sample)' } })

  // ── Deliveries ────────────────────────────────────────────────────────────────
  const delivery = (shipmentIdx: number) => prisma.delivery.findFirstOrThrow({ where: { shipmentId: ship(shipmentIdx).id } })
  const d = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7, 8].map(delivery))
  const give = (idx: number[], driverIdx: number) => bulkAssignDriver(prisma, { deliveryIds: idx.map((i) => d[i].id), driverId: drivers[driverIdx].id, userId: lebanon })
  await once('B-assign-1', () => give([0, 1, 2], 0)) // load 1, driver 1
  await once('B-assign-2', () => give([3, 4], 1))
  await once('B-assign-3', () => give([5, 6], 2)) // load 2
  for (const i of [0, 1, 2, 3]) await once(`B-out-${i}`, () => updateDeliveryStatus(prisma, d[i].id, { status: 'OUT_FOR_DELIVERY', userId: lebanon }))
  for (const i of [0, 1, 2]) await once(`B-delivered-${i}`, () => updateDeliveryStatus(prisma, d[i].id, { status: 'DELIVERED', userId: lebanon }))
  await once('B-out-5', () => updateDeliveryStatus(prisma, d[5].id, { status: 'OUT_FOR_DELIVERY', userId: lebanon }))
  await once('B-delayed-6', () => updateDeliveryStatus(prisma, d[6].id, { status: 'DELAYED', reason: 'Customer asked for a later day (Demo)', userId: lebanon }))

  // Money collected by the drivers: full, partial and not yet.
  const due = async (i: number) => Number((await prisma.delivery.findUniqueOrThrow({ where: { id: d[i].id } })).amountDue.toString())
  await recordCollection(prisma, { deliveryId: d[0].id, amount: (await due(0)).toFixed(2), paymentMethod: 'Cash', createdById: lebanon, actingDriverId: drivers[0].id, clientMutationId: `${tag}-col-0` })
  await recordCollection(prisma, { deliveryId: d[1].id, amount: ((await due(1)) / 2).toFixed(2), paymentMethod: 'Cash', createdById: lebanon, actingDriverId: drivers[0].id, clientMutationId: `${tag}-col-1a` })
  // Delivery 3 (index 2) is delivered but nothing collected yet: the customer owes it.
  // The first driver hands part of the cash to the Lebanon office.
  await once('B-handover', async () => {
    const held = Number((await getDriverMoney(prisma, drivers[0].id)).cashHeld)
    await recordHandover(prisma, { driverId: drivers[0].id, cashboxAccountId: lebanonBox.id, amountReceived: Math.floor(held / 2).toFixed(2), createdById: lebanon, canApplyDeductions: false })
  })

  // ── Customers and merchants pay ───────────────────────────────────────────────
  const customerAccount = (i: number) => prisma.account.findFirstOrThrow({ where: { customerId: customers[i].id } })
  const merchantAccount = (i: number) => prisma.account.findFirstOrThrow({ where: { merchantId: merchants[i].id } })
  const c5 = await customerAccount(2) // electronics customer: company funded the goods in full
  await recordPayment(prisma, { accountId: c5.id, amount: '1000.00', paymentMethod: 'Bank Transfer', reference: 'DEMO-TRF-001', appliesTo: 'GOODS', cashboxAccountId: lebanonBox.id, createdById: finance, clientMutationId: `${tag}-pay-c2` })
  const c0 = await customerAccount(0)
  await recordPayment(prisma, { accountId: c0.id, amount: '50.00', paymentMethod: 'Cash', appliesTo: 'SHIPPING', cashboxAccountId: lebanonBox.id, createdById: finance, clientMutationId: `${tag}-pay-c0` })
  const m2 = await merchantAccount(2) // Anadolu Electronics: owed for company-funded goods
  const m2Owed = Number(await bal(m2.id))
  if (m2Owed > 0) await recordPayment(prisma, { accountId: m2.id, amount: Math.min(m2Owed, 1000).toFixed(2), paymentMethod: 'Bank Transfer', reference: 'DEMO-MRC-001', cashboxAccountId: turkeyBox.id, createdById: finance, clientMutationId: `${tag}-pay-m2` })

  // ── Money moves, employees, expenses ──────────────────────────────────────────
  await createTransfer(prisma, { fromAccountId: turkeyBox.id, toAccountId: lebanonBox.id, amount: '3000.00', notes: 'Demo: float for the Lebanon office', createdById: finance, clientMutationId: `${tag}-trf-1` })
  const empAcc = async (i: number) => prisma.account.findUniqueOrThrow({ where: { employeeId: employees[i].id } })
  const e0 = await empAcc(0)
  await recordAdvance(prisma, { employeeAccountId: e0.id, amount: '300.00', description: 'Demo salary advance', createdById: finance, clientMutationId: `${tag}-adv-0`, cashboxAccountId: turkeyBox.id })
  await recordRepayment(prisma, { employeeAccountId: e0.id, amount: '100.00', description: 'Demo part repayment', createdById: finance, clientMutationId: `${tag}-rep-0`, cashboxAccountId: turkeyBox.id })
  const e1 = await empAcc(1)
  await recordAdvance(prisma, { employeeAccountId: e1.id, amount: '150.00', description: 'Demo advance', createdById: finance, clientMutationId: `${tag}-adv-1`, cashboxAccountId: turkeyBox.id })

  for (const [category, amount, office, loadRef] of [
    ['INTERNATIONAL_FREIGHT', '640.00', 'TURKEY', load1.id], ['TURKEY_TRUCKING', '120.00', 'TURKEY', load1.id], ['CUSTOMS', '210.00', 'LEBANON', load1.id],
    ['PACKAGING', '45.00', 'TURKEY', load2.id], ['INTERNATIONAL_FREIGHT', '380.00', 'TURKEY', load2.id], ['MISCELLANEOUS', '25.00', 'LEBANON', undefined],
  ] as const) {
    await createExpense(prisma, {
      category, amount, currencyId: usd.id, expenseDate: new Date(), description: `Demo ${category.toLowerCase().replace(/_/g, ' ')} (sample)`,
      loadId: loadRef, office, createdById: finance, cashboxAccountId: office === 'TURKEY' ? turkeyBox.id : lebanonBox.id, clientMutationId: `${tag}-exp-${category}-${amount}`,
    })
  }
  // One mistake, corrected the proper way (a reversal with a reason, nothing deleted).
  const mistake = await createExpense(prisma, {
    category: 'MISCELLANEOUS', amount: '90.00', currencyId: usd.id, expenseDate: new Date(), description: 'Demo expense entered by mistake (sample)',
    office: 'LEBANON', createdById: finance, cashboxAccountId: lebanonBox.id, clientMutationId: `${tag}-exp-mistake`,
  })
  await once('D-reversal', () => reverseEvent(prisma, { kind: 'EXPENSE', id: mistake.id, reason: 'Demo: entered twice by mistake', actorId: admin }))

  // ── Invoices for the delivered shipments ──────────────────────────────────────
  for (const i of [0, 1, 2]) {
    await issueInvoice(prisma, { customerId: ship(i).customerId, shipmentIds: [ship(i).id], notes: 'Demo invoice (sample data)', userId: owner, clientMutationId: `${tag}-inv-${i}` })
  }

  // ── A cash count that agrees with the system ──────────────────────────────────
  await recordCashCount(prisma, { accountId: lebanonBox.id, countedAmount: await bal(lebanonBox.id), explanation: 'Demo count: agrees with the system', createdById: finance, clientMutationId: `${tag}-count-1` })

  const counts = {
    customers: await prisma.customer.count(), merchants: await prisma.merchant.count(), drivers: await prisma.driver.count(), employees: await prisma.employee.count(),
    receivings: await prisma.receiving.count(), shipments: await prisma.shipment.count(), loads: await prisma.load.count(), deliveries: await prisma.delivery.count(),
    collections: await prisma.collection.count(), invoices: await prisma.invoice.count(), expenses: await prisma.expense.count(), ledgerEntries: await prisma.ledgerEntry.count(),
  }
  console.log('Demo data created:', JSON.stringify(counts))
  console.log(`Cash now: Turkey ${await bal(turkeyBox.id)} USD, Lebanon ${await bal(lebanonBox.id)} USD`)
  if (driverPassword) {
    console.log('\nNEW TEST ACCOUNT (shown ONCE, stored nowhere, must be changed at first sign in):\n')
    console.log(`DRIVER               ${driverEmail.padEnd(40)} ${driverPassword}\n`)
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
