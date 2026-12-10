import type { FastifyInstance } from 'fastify'
import type { Permission } from '../auth/permissions.js'
import { serialize } from '../utils/serialize.js'

type Hit = { id: string; title: string; subtitle: string; to: string }
type Group = { type: string; label: string; items: Hit[] }

const LIMIT = 5

/**
 * One search box for the whole app. It only searches what the signed-in person may open,
 * so a driver or a Lebanon user never sees customers, merchants or loads they cannot reach.
 */
export async function searchRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate] }, async (request) => {
    const q = String((request.query as { q?: string }).q ?? '').trim()
    if (q.length < 2) return serialize({ groups: [] satisfies Group[] })
    const { permissions, role } = request.authUser!
    const can = (p: Permission) => permissions.includes(p)
    const ci = { contains: q, mode: 'insensitive' as const }
    const groups: Group[] = []
    if (role === 'DRIVER') return serialize({ groups })

    const jobs: Array<Promise<Group | null>> = []

    if (can('customers:read')) {
      jobs.push(
        app.prisma.customer
          .findMany({
            where: { deletedAt: null, OR: [{ name: ci }, { code: ci }, { phone: ci }, { companyName: ci }] },
            take: LIMIT,
            orderBy: { name: 'asc' },
            select: { id: true, name: true, code: true, phone: true, status: true },
          })
          .then((rows) => ({
            type: 'customers',
            label: 'Customers',
            items: rows.map((c) => ({
              id: c.id,
              title: c.name,
              subtitle: `${c.code} · ${c.phone}${c.status === 'ON_HOLD' ? ' · On Hold' : c.status === 'BLOCKED' ? ' · Blocked' : c.status === 'INACTIVE' ? ' · Archived' : ''}`,
              to: `/customers/${c.id}`,
            })),
          })),
      )
    }
    if (can('shipments:read')) {
      jobs.push(
        app.prisma.shipment
          .findMany({
            where: { archivedAt: null, OR: [{ shipmentNumber: ci }, { packageBagNumber: ci }, { customerNameSnapshot: ci }, { customer: { code: ci } }, { externalDocumentNumber: ci }, { description: ci }] },
            take: LIMIT,
            orderBy: { createdAt: 'desc' },
            select: { id: true, shipmentNumber: true, customer: { select: { name: true, code: true } }, status: true, method: true },
          })
          .then((rows) => ({
            type: 'shipments',
            label: 'Shipments',
            items: rows.map((s) => ({
              id: s.id,
              title: s.shipmentNumber,
              subtitle: `${s.customer.name} (${s.customer.code}) · ${(s.method === 'AIR' ? 'Air' : s.method === 'LAND' ? 'Land' : 'Sea')} · ${s.status.toLowerCase().replace(/_/g, ' ')}`,
              to: `/shipments/${s.id}`,
            })),
          })),
      )
    }
    if (can('loads:read')) {
      jobs.push(
        app.prisma.load
          .findMany({
            where: { OR: [{ loadNumber: ci }, { origin: ci }, { destination: ci }, { transportReference: ci }, { carrierName: ci }] },
            take: LIMIT,
            orderBy: { createdAt: 'desc' },
            select: { id: true, loadNumber: true, method: true, status: true },
          })
          .then((rows) => ({
            type: 'loads',
            label: 'Loads',
            items: rows.map((l) => ({
              id: l.id,
              title: l.loadNumber,
              subtitle: `${(l.method === 'AIR' ? 'Air' : l.method === 'LAND' ? 'Land' : 'Sea')} · ${l.status.toLowerCase().replace(/_/g, ' ')}`,
              to: `/loads/${l.id}`,
            })),
          })),
      )
    }
    if (can('orders:read')) {
      jobs.push(
        app.prisma.customerOrder
          .findMany({
            where: { OR: [{ orderNumber: ci }, { description: ci }, { customer: { name: ci } }, { customer: { code: ci } }] },
            take: LIMIT,
            orderBy: { createdAt: 'desc' },
            select: { id: true, orderNumber: true, status: true, customer: { select: { name: true, code: true } } },
          })
          .then((rows) => ({
            type: 'orders',
            label: 'Customer orders',
            items: rows.map((o) => ({
              id: o.id,
              title: o.orderNumber,
              subtitle: `${o.customer.code} · ${o.customer.name} · ${o.status.toLowerCase().replace(/_/g, ' ')}`,
              to: `/customer-orders/${o.id}/workspace`,
            })),
          })),
      )
    }
    if (can('receiving:read')) {
      jobs.push(
        app.prisma.receiving
          .findMany({
            where: { OR: [{ receivingNumber: ci }, { externalDocumentNumber: ci }, { packageBagNumber: ci }, { customer: { name: ci } }] },
            take: LIMIT,
            orderBy: { receivedAt: 'desc' },
            select: { id: true, receivingNumber: true, status: true, customer: { select: { name: true, code: true } }, merchant: { select: { name: true } } },
          })
          .then((rows) => ({
            type: 'receivings',
            label: 'Goods received',
            items: rows.map((r) => ({
              id: r.id,
              title: r.receivingNumber,
              subtitle: `${r.customer ? `${r.customer.name} (${r.customer.code})` : 'Customer'} · ${r.merchant?.name ?? 'Merchant'} · ${r.status.toLowerCase().replace(/_/g, ' ')}`,
              to: `/turkey-receiving?receiving=${r.id}`,
            })),
          })),
      )
    }
    if (can('drivers:read')) {
      jobs.push(
        app.prisma.driver
          .findMany({
            where: { OR: [{ name: ci }, { code: ci }, { phone: ci }] },
            take: LIMIT,
            orderBy: { name: 'asc' },
            select: { id: true, name: true, code: true, phone: true },
          })
          .then((rows) => ({
            type: 'drivers',
            label: 'Drivers',
            items: rows.map((d) => ({ id: d.id, title: d.name, subtitle: `${d.code} · ${d.phone}`, to: `/drivers/${d.id}` })),
          })),
      )
    }
    if (can('merchants:read')) {
      jobs.push(
        app.prisma.merchant
          .findMany({
            where: { OR: [{ name: ci }, { code: ci }, { phone: ci }] },
            take: LIMIT,
            orderBy: { name: 'asc' },
            select: { id: true, name: true, code: true, phone: true },
          })
          .then((rows) => ({
            type: 'merchants',
            label: 'Merchants',
            items: rows.map((m) => ({ id: m.id, title: m.name, subtitle: `${m.code}${m.phone ? ` · ${m.phone}` : ''}`, to: `/merchants/${m.id}` })),
          })),
      )
    }

    // Deliveries (Lebanon office): by delivery, shipment or bag number, phone or customer. Opens the board filtered on it.
    if (can('deliveries:read')) {
      jobs.push(
        app.prisma.delivery
          .findMany({
            where: { OR: [{ deliveryNumber: ci }, { customerPhoneSnapshot: ci }, { customer: { name: ci } }, { customer: { code: ci } }, { shipment: { shipmentNumber: ci } }, { shipment: { packageBagNumber: ci } }] },
            take: LIMIT,
            orderBy: { createdAt: 'desc' },
            select: { id: true, deliveryNumber: true, deliveryStatus: true, customer: { select: { name: true, code: true } }, shipment: { select: { shipmentNumber: true } } },
          })
          .then((rows) => ({
            type: 'deliveries',
            label: 'Deliveries',
            items: rows.map((d) => ({ id: d.id, title: d.deliveryNumber ?? d.shipment.shipmentNumber, subtitle: `${d.shipment.shipmentNumber} · ${d.customer.name} (${d.customer.code}) · ${d.deliveryStatus.toLowerCase().replace(/_/g, ' ')}`, to: `/deliveries?q=${encodeURIComponent(d.shipment.shipmentNumber)}` })),
          })),
      )
    }

    for (const group of await Promise.all(jobs)) if (group && group.items.length > 0) groups.push(group)
    return serialize({ groups })
  })

  /**
   * Scan (barcode or typed code + Enter): the one record an exact code points to, among those the person may open.
   * Bag numbers, receiving, shipment, delivery and load numbers. A keyboard / USB scanner types the code and Enter.
   */
  app.get('/scan', { preHandler: [app.authenticate] }, async (request) => {
    const code = String((request.query as { code?: string }).code ?? '').trim()
    if (code.length < 2) return serialize({ match: null })
    const { permissions, role } = request.authUser!
    const can = (p: Permission) => permissions.includes(p)
    const eq = { equals: code, mode: 'insensitive' as const }
    if (role !== 'DRIVER' && can('receiving:read')) {
      const r = await app.prisma.receiving.findFirst({ where: { OR: [{ packageBagNumber: eq }, { receivingNumber: eq }] }, select: { id: true, receivingNumber: true } })
      if (r) return serialize({ match: { type: 'receiving', id: r.id, label: r.receivingNumber, to: `/turkey-receiving?receiving=${r.id}` } })
    }
    if (role !== 'DRIVER' && can('shipments:read')) {
      const s = await app.prisma.shipment.findFirst({ where: { OR: [{ shipmentNumber: eq }, { packageBagNumber: eq }] }, select: { id: true, shipmentNumber: true } })
      if (s) return serialize({ match: { type: 'shipment', id: s.id, label: s.shipmentNumber, to: `/shipments/${s.id}` } })
    }
    if (can('deliveries:read')) {
      const d = await app.prisma.delivery.findFirst({
        where: { OR: [{ deliveryNumber: eq }, { shipment: { shipmentNumber: eq } }, { shipment: { packageBagNumber: eq } }], ...(role === 'DRIVER' ? { driver: { user: { id: request.authUser!.id } } } : {}) },
        select: { id: true, deliveryNumber: true, shipment: { select: { shipmentNumber: true } } },
      })
      if (d) return serialize({ match: { type: 'delivery', id: d.id, label: d.deliveryNumber ?? d.shipment.shipmentNumber, to: `/deliveries?q=${encodeURIComponent(d.shipment.shipmentNumber)}` } })
    }
    if (role !== 'DRIVER' && can('loads:read')) {
      const l = await app.prisma.load.findFirst({ where: { OR: [{ loadNumber: eq }, { transportReference: eq }] }, select: { id: true, loadNumber: true } })
      if (l) return serialize({ match: { type: 'load', id: l.id, label: l.loadNumber, to: `/loads/${l.id}` } })
    }
    return serialize({ match: null })
  })
}
