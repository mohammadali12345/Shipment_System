/**
 * LOCAL sample data for the Depot page: three of every case, from a load on the way to goods that came back.
 * It only adds records, through the same services the screens use, and refuses any database that is not local *_test.
 *   DATABASE_URL=postgresql://…@127.0.0.1:5437/…_test npx tsx server/src/scripts/depot-samples.ts
 */
import { PrismaClient } from '@prisma/client'
import { createCustomer } from '../services/master/customerService.js'
import { createDriver } from '../services/master/driverService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { bulkAssignDriver, bulkPlanDriver, bulkPlanShipmentDriver, updateDeliveryStatus } from '../services/operations/deliveryService.js'
import * as depot from '../services/operations/depotService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { assignShipmentsToLoad, createLoad } from '../services/operations/shipmentLoadService.js'

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://none/none')
if (url.hostname !== '127.0.0.1' || !url.pathname.endsWith('_test')) throw new Error('Refused: sample data goes only into a local database named *_test.')

const prisma = new PrismaClient()
const stamp = Date.now().toString(36)
let seq = 0
const uid = () => `sample-${stamp}-${++seq}`
const day = (n: number) => new Date(Date.now() + n * 86400000)
const SHOPS = ['Cedar Boutique', 'محل الأرز', 'Blue Door Shop', 'Nour Fashion', 'متجر النجمة', 'City Shoes', 'Golden Thread', 'محل الورد', 'Sunny Kids', 'Corner Style']
const METHODS = ['AIR', 'SEA', 'LAND'] as const

async function main() {
  const staff = (role: 'OWNER' | 'TURKEY_OPERATIONS' | 'LEBANON_OPERATIONS') => prisma.user.findFirstOrThrow({ where: { role, active: true }, orderBy: { createdAt: 'asc' } }).then((u) => u.id)
  const [owner, turkey, lebanon] = [await staff('OWNER'), await staff('TURKEY_OPERATIONS'), await staff('LEBANON_OPERATIONS')]
  const usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
  const goodsTypes = await prisma.goodsType.findMany({ take: 3 })
  const areas = await prisma.area.findMany({ where: { active: true }, take: 3, orderBy: { name: 'asc' } })
  const merchant = await createMerchant(prisma, { name: `Sample Merchant ${stamp}`, userId: owner })
  const supervisor = ['depot:verify', 'depot:resolve']

  // Three drivers; the first one is a driver with a login, when there is one, so his own job list can be opened.
  const withLogin = await prisma.user.findFirst({ where: { role: 'DRIVER', active: true, driver: { is: { status: 'ACTIVE' } } }, select: { driver: { select: { id: true } } }, orderBy: { createdAt: 'asc' } })
  const drivers: string[] = withLogin?.driver ? [withLogin.driver.id] : []
  while (drivers.length < 3) drivers.push((await createDriver(prisma, { name: `Sample Driver ${drivers.length + 1}`, phone: `+9617000100${drivers.length + 1}`, areaIds: [areas[drivers.length % areas.length].id], userId: owner })).id)

  async function load(title: string, count: number, o: { arrive?: boolean; ready?: boolean; eta?: number } = {}) {
    const method = METHODS[seq % 3]
    const l = await createLoad(prisma, { method, origin: 'Istanbul', destination: 'Beirut', createdById: turkey, clientMutationId: uid() })
    const ships: Array<{ id: string; parcels: number }> = []
    for (let i = 0; i < count; i++) {
      const n = ++seq
      const customer = await createCustomer(prisma, { name: `${SHOPS[n % SHOPS.length]} ${n}`, phone: `+96170${String(200000 + n)}`, address: `Main Street, building ${n}`, areaId: areas[n % areas.length].id, airShippingRatePerKg: '6.00', seaShippingRatePerKg: '3.00', landShippingRatePerKg: '4.00', canManageRules: true, userId: owner, clientMutationId: uid() })
      const parcels = 2 + (n % 3)
      const r = await createReceiving(prisma, { customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsTypes[n % goodsTypes.length].id, description: `Sample: ${title}`, parcels, pieces: parcels * 10, weightKg: String(parcels * 5), goodsInvoiceValue: '200.00', goodsCurrencyId: usd, createdById: turkey, clientMutationId: uid() })
      ships.push(await createShipmentFromReceiving(prisma, r.id, { method, shippingCurrencyId: usd, createdById: turkey, clientMutationId: uid() }))
    }
    await assignShipmentsToLoad(prisma, { shipmentIds: ships.map((s) => s.id), loadId: l.id, userId: turkey })
    for (const s of ['LOADING', 'ON_THE_WAY'] as const) await updateLoadStatus(prisma, l.id, s, turkey)
    await prisma.load.update({ where: { id: l.id }, data: { estimatedArrivalDate: day(o.eta ?? 0) } })
    if (o.arrive || o.ready) {
      await updateLoadStatus(prisma, l.id, 'ARRIVED', lebanon)
      await processLoadArrival(prisma, l.id, lebanon, uid())
    }
    if (o.ready) {
      for (const s of ['UNLOADING', 'READY_FOR_DELIVERY'] as const) await updateLoadStatus(prisma, l.id, s, lebanon)
    }
    const rows = await prisma.delivery.findMany({ where: { loadId: l.id }, include: { shipment: { select: { id: true, parcels: true } } }, orderBy: { deliveryNumber: 'asc' } })
    console.log(`${l.loadNumber}  ${title}: ${count} customer(s)`)
    return { id: l.id, ships, deliveries: rows }
  }
  const count = (shipmentId: string, receivedParcels: number, damagedParcels = 0) => depot.checkShipmentCartons(prisma, { shipmentId, receivedParcels, damagedParcels, actorId: lebanon })
  /** Three counted deliveries, one per driver unless one driver is given. */
  async function counted(title: string, assign: 'none' | 'each' | number = 'none') {
    const l = await load(title, 3, { ready: true })
    for (const d of l.deliveries) await count(d.shipment.id, d.shipment.parcels)
    if (assign !== 'none') for (const [i, d] of l.deliveries.entries()) await bulkAssignDriver(prisma, { deliveryIds: [d.id], driverId: drivers[assign === 'each' ? i : assign], userId: lebanon })
    return l.deliveries
  }
  const hand = (ids: string[]) => depot.handOverGoods(prisma, { items: ids.map((deliveryId) => ({ deliveryId })), actorId: lebanon })
  const status = (id: string, s: 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED' | 'DELAYED', reason?: string) => updateDeliveryStatus(prisma, id, { status: s, reason, userId: lebanon })

  // 1. On the way: air, sea and land; one is late. A driver is already planned for one of them.
  const coming = [await load('on the way', 3, { eta: 3 }), await load('on the way', 3, { eta: 6 }), await load('on the way, late', 3, { eta: -2 })]
  await bulkPlanShipmentDriver(prisma, { shipmentIds: coming[0].ships.map((s) => s.id), driverId: drivers[1], userId: lebanon })
  // 2. Arrived, to count.
  for (let i = 0; i < 3; i++) await load('arrived, to count', 3, { arrive: true })
  // 3. Differences: missing, damaged and extra goods; one open, one with the supervisor, one resolved.
  for (const step of ['open', 'with the supervisor', 'resolved'] as const) {
    const l = await load(`differences ${step}`, 3, { ready: true })
    const [a, b, c] = l.deliveries
    await count(a.shipment.id, a.shipment.parcels - 1)
    await count(b.shipment.id, b.shipment.parcels, 1)
    await count(c.shipment.id, c.shipment.parcels)
    await depot.reportDepotIssue(prisma, { loadId: l.id, kind: 'UNEXPECTED', parcels: 1, description: 'One carton without a label', actorId: lebanon })
    for (const i of await prisma.depotIssue.findMany({ where: { loadId: l.id } })) {
      if (step === 'with the supervisor') await depot.updateDepotIssue(prisma, { issueId: i.id, action: 'ESCALATE', actorId: lebanon, actorPermissions: [] })
      if (step === 'resolved') await depot.updateDepotIssue(prisma, { issueId: i.id, action: 'RESOLVE', resolution: 'Checked with the Turkey office', actorId: owner, actorPermissions: supervisor })
    }
    if (step === 'resolved') await depot.completeLoadVerification(prisma, { loadId: l.id, actorId: owner, actorPermissions: supervisor })
  }
  // 4–8. Waiting for a driver, planned, ready to hand over, in a batch, with the driver.
  await counted('waiting for a driver')
  await bulkPlanDriver(prisma, { deliveryIds: (await counted('driver planned')).map((d) => d.id), driverId: drivers[0], userId: lebanon })
  await counted('ready to hand over', 0)
  for (const i of [0, 1, 2]) await depot.prepareBatch(prisma, { deliveryIds: (await counted('in a prepared batch', i)).map((d) => d.id), actorId: lebanon })
  await hand((await counted('with the driver', 'each')).map((d) => d.id))
  // 9–12. On the road, delivered, delayed, not delivered.
  for (const [title, then] of [['on the road', null], ['delivered', 'DELIVERED'], ['delayed', 'DELAYED'], ['not delivered', 'FAILED']] as const) {
    const rows = await counted(title, 'each')
    await hand(rows.map((d) => d.id))
    for (const d of rows) {
      await status(d.id, 'OUT_FOR_DELIVERY')
      if (then) await status(d.id, then, then === 'DELIVERED' ? undefined : 'Shop was closed')
    }
  }
  // 13. Came back: good, damaged and incomplete.
  const back = await counted('came back', 'each')
  await hand(back.map((d) => d.id))
  for (const [i, condition] of (['GOOD', 'DAMAGED', 'INCOMPLETE'] as const).entries()) {
    const d = back[i]
    await status(d.id, 'OUT_FOR_DELIVERY')
    await status(d.id, 'FAILED', 'Customer was not home')
    await depot.returnGoodsToDepot(prisma, { deliveryId: d.id, reason: 'Customer was not home', condition, cartons: condition === 'INCOMPLETE' ? d.shipment.parcels - 1 : undefined, actorId: lebanon })
  }
  console.log('Done.')
}

main().finally(() => prisma.$disconnect())
