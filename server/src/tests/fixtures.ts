/**
 * Shared builders for integration tests in the ISOLATED test database: a customer with a shipment on a load that
 * has arrived and is Ready for Delivery (one delivery due 100.00 at 10.00/kg for 10 kg), cashboxes, drivers, etc.
 */
import type { PrismaClient } from '@prisma/client'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createLoad, assignShipmentsToLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { getAccountBalance } from '../services/finance/ledger.js'

export async function makeWorld(prisma: PrismaClient, uid: (label: string) => string) {
  const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email } }).then((u) => u.id)
  const [owner, admin, finance, turkey, lebanon] = await Promise.all([
    user('owner@dev.shiperp.local'), user('admin@dev.shiperp.local'), user('finance@dev.shiperp.local'),
    user('turkey@dev.shiperp.local'), user('lebanon@dev.shiperp.local'),
  ])
  const usdRow = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
  const usd = usdRow.id
  const goodsType = (await prisma.goodsType.findFirstOrThrow()).id
  const boxes = await prisma.account.findMany({ where: { type: 'INTERNAL', currencyId: usd }, orderBy: { createdAt: 'asc' } })
  // cashA takes customers' money (Lebanon), cashB pays merchants (Turkey).
  const cashA = boxes.find((b) => /lebanon/i.test(b.label ?? ''))!.id
  const cashB = boxes.find((b) => /turkey/i.test(b.label ?? ''))!.id

  const bal = async (id: string) => (await getAccountBalance(prisma, id)).balance.toFixed(2)

  async function newShipment(goods = '1000.00', parcels = 1) {
    const customer = await createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: owner, clientMutationId: uid('cm') })
    const merchant = await createMerchant(prisma, { name: uid('m'), userId: owner })
    const receiving = await createReceiving(prisma, {
      customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType, description: 'x', parcels, pieces: 1,
      weightKg: '10.000', goodsInvoiceValue: goods, goodsCurrencyId: usd, createdById: turkey, clientMutationId: uid('r'),
    })
    const shipment = await createShipmentFromReceiving(prisma, receiving.id, {
      method: 'SEA', shippingCurrencyId: usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't',
      createdById: turkey, clientMutationId: uid('s'),
    })
    const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: turkey, clientMutationId: uid('l') })
    // Fixture loads behave like loads created before 4 Dec 2026 (no mandatory depot handover); the handover rule has its own test.
    await prisma.load.update({ where: { id: load.id }, data: { depotHandoverRequired: false } })
    await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: turkey })
    for (const s of ['LOADING', 'ON_THE_WAY', 'ARRIVED'] as const) await updateLoadStatus(prisma, load.id, s, turkey)
    return { customer, merchant, receiving, shipment, load }
  }

  async function readyDelivery(parcels = 1) {
    const s = await newShipment('1000.00', parcels)
    await processLoadArrival(prisma, s.load.id, lebanon, uid('arr'))
    await updateLoadStatus(prisma, s.load.id, 'UNLOADING', lebanon)
    await updateLoadStatus(prisma, s.load.id, 'READY_FOR_DELIVERY', lebanon)
    const delivery = await prisma.delivery.findFirstOrThrow({ where: { shipmentId: s.shipment.id } })
    const account = await prisma.account.findFirstOrThrow({ where: { customerId: s.customer.id } })
    return { ...s, delivery, account }
  }

  return { owner, admin, finance, turkey, lebanon, usd, usdRow, goodsType, cashA, cashB, bal, newShipment, readyDelivery }
}
