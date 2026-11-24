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
            where: { archivedAt: null, OR: [{ shipmentNumber: ci }, { customerNameSnapshot: ci }, { externalDocumentNumber: ci }, { description: ci }] },
            take: LIMIT,
            orderBy: { createdAt: 'desc' },
            select: { id: true, shipmentNumber: true, customerNameSnapshot: true, status: true, method: true },
          })
          .then((rows) => ({
            type: 'shipments',
            label: 'Shipments',
            items: rows.map((s) => ({
              id: s.id,
              title: s.shipmentNumber,
              subtitle: `${s.customerNameSnapshot ?? 'Customer'} · ${s.method === 'AIR' ? 'Air' : 'Sea'} · ${s.status.toLowerCase().replace(/_/g, ' ')}`,
              to: `/shipments/${s.id}`,
            })),
          })),
      )
    }
    if (can('loads:read')) {
      jobs.push(
        app.prisma.load
          .findMany({
            where: { OR: [{ loadNumber: ci }, { origin: ci }, { destination: ci }] },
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
              subtitle: `${l.method === 'AIR' ? 'Air' : 'Sea'} · ${l.status.toLowerCase().replace(/_/g, ' ')}`,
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
            select: { id: true, receivingNumber: true, status: true, customer: { select: { name: true } }, merchant: { select: { name: true } } },
          })
          .then((rows) => ({
            type: 'receivings',
            label: 'Goods received',
            items: rows.map((r) => ({
              id: r.id,
              title: r.receivingNumber,
              subtitle: `${r.customer?.name ?? 'Customer'} · ${r.merchant?.name ?? 'Merchant'} · ${r.status.toLowerCase().replace(/_/g, ' ')}`,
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

    for (const group of await Promise.all(jobs)) if (group && group.items.length > 0) groups.push(group)
    return serialize({ groups })
  })
}
