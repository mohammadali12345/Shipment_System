/**
 * Customer selection (6 Dec 2026): the ranked customer lookup and the Add Goods customer context.
 * - similar names, code and phone (digits only) search, inactive customers hidden;
 * - orders and merchant orders with their stage and what each has received;
 * - shared cartons show only the chosen customer's own lines;
 * - no money in either answer; Turkey can use both, Lebanon cannot read receiving context, a driver neither.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createReceiving } from '../services/operations/receivingService.js'
import { createCustomerOrder, createMerchantOrder, syncMerchantOrderStatus } from '../services/operations/customerOrderService.js'
import { makeWorld } from './fixtures.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `CSEL${Date.now().toString(36).toUpperCase()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const digits7 = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999))

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Customer selection: lookup and receiving context (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const get = async (role: string, url: string) => {
    const res = await app.inject({ method: 'GET', url: `/api${url}`, headers: { authorization: `Bearer ${tok[role]}` } })
    return { status: res.statusCode, body: JSON.parse(res.body || '{}') as any, raw: res.body } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  const cust = (name: string, phone: string, extra: Record<string, unknown> = {}) =>
    createCustomer(prisma, { name, phone, userId: w.owner, clientMutationId: uid('c'), ...extra } as never)

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'turkey', 'lebanon', 'driver']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (res.json() as { token: string }).token
    }
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('ranks similar names, finds a code exactly, matches a phone typed with spaces and hides inactive customers', async () => {
    const p1 = digits7(), p2 = digits7(), p3 = digits7()
    const exact = await cust(`${TAG} Zaher Haddad`, `+961 70 ${p1}`)
    const sons = await cust(`${TAG} Zaher Haddad Sons`, `+961 71 ${p2}`)
    const other = await cust(`${TAG} Haddad Zaher`, `+961 76 ${p3}`)
    const p4 = digits7()
    await prisma.customer.update({ where: { id: other.id }, data: { secondaryPhone: `+90 555 ${p4.slice(0, 3)} ${p4.slice(3)}` } })
    const gone = await cust(`${TAG} Zaher Haddad Old`, '+96103000000')
    await prisma.customer.update({ where: { id: gone.id }, data: { status: 'INACTIVE' } })

    const byName = await get('turkey', `/customers/lookup?q=${encodeURIComponent(`${TAG} Zaher Haddad`)}`)
    expect(byName.status).toBe(200)
    const ids = byName.body.data.map((r: { id: string }) => r.id)
    expect(ids[0]).toBe(exact.id) // exact name first
    expect(ids).toContain(sons.id)
    expect(ids).toContain(other.id) // same words in another order
    expect(ids.indexOf(other.id)).toBeGreaterThan(ids.indexOf(sons.id))
    expect(ids).not.toContain(gone.id) // inactive hidden by default
    // Similar names stay distinguishable: every row carries its own unique code.
    const codes = byName.body.data.map((r: { code: string }) => r.code)
    expect(new Set(codes).size).toBe(codes.length)

    const withInactive = await get('turkey', `/customers/lookup?q=${encodeURIComponent(`${TAG} Zaher Haddad`)}&activeOnly=false`)
    expect(withInactive.body.data.map((r: { id: string }) => r.id)).toContain(gone.id)

    const byCode = await get('turkey', `/customers/lookup?q=${encodeURIComponent(sons.code)}`)
    expect(byCode.body.data[0].id).toBe(sons.id)

    // "70 1234567" typed with spaces finds "+961 70 1234567"; digits are compared, not characters.
    const byPhone = await get('turkey', `/customers/lookup?q=${encodeURIComponent(`${p1.slice(0, 3)} ${p1.slice(3)}`)}`)
    expect(byPhone.body.data.map((r: { id: string }) => r.id)).toContain(exact.id)

    const bySecondPhone = await get('turkey', `/customers/lookup?q=${encodeURIComponent(`555${p4}`)}`)
    expect(bySecondPhone.body.data.map((r: { id: string }) => r.id)).toContain(other.id)

    const none = await get('turkey', `/customers/lookup?q=${encodeURIComponent("qwzx nobody vbkj")}`)
    expect(none.status).toBe(200)
    expect(none.body.data).toEqual([])
  })

  it('finds Arabic names in either spelling, Arabic digits, a local phone form, and tells identical names apart', async () => {
    const find = async (q: string, path = '/customers/lookup?q=') => {
      const res = await get('turkey', `${path}${encodeURIComponent(q)}`)
      expect(res.status).toBe(200)
      return res.body.data.map((r: { id: string }) => r.id) as string[]
    }
    const p1 = digits7().slice(0, 6), p2 = digits7().slice(0, 6)
    const one = await cust(`أحمد ${TAG} فاطمة`, `+961 3 ${p1}`, { address: 'Tripoli, Mina road' })
    const two = await cust(`أحمد ${TAG} فاطمة`, `+961 70 ${p2}`, { address: 'Saida, old market' })
    const abd = await cust(`عبد الله ${TAG}`, `+961 71 ${digits7().slice(0, 6)}`)

    for (const q of [`أحمد ${TAG}`, `احمد ${TAG} فاطمه`, `اَحْمَد ${TAG}`, `فاطمه ${TAG}`]) expect(await find(q), q).toEqual(expect.arrayContaining([one.id, two.id]))
    expect(await find(`عبدالله ${TAG}`)).toContain(abd.id)
    const arabicDigits = (s: string) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)])
    for (const q of [`03 ${p1}`, `+9613${p1}`, `009613${p1}`, arabicDigits(`03${p1}`)]) expect(await find(q), q).toContain(one.id)

    // Identical names: a part of the phone or the place leaves the right one, and every row carries its address.
    expect(await find(`احمد ${TAG} saida`)).toEqual([two.id])
    expect(await find(`احمد ${TAG} ${p1}`)).toEqual([one.id])
    const rows = (await get('turkey', `/customers/lookup?q=${encodeURIComponent(`احمد ${TAG}`)}`)).body.data as Array<{ address: string }>
    expect(rows.map((r) => r.address).sort()).toEqual(['Saida, old market', 'Tripoli, Mina road'])

    // "42" or "c42" puts C-042 first; % and _ are plain characters; the Customers page uses the same search.
    const n = one.code.replace(/\D/g, '').replace(/^0+/, '')
    expect((await find(n))[0]).toBe(one.id)
    expect((await find(`c${n}`))[0]).toBe(one.id)
    expect(await find(`${TAG}%_`)).toEqual([])
    expect(await find(`احمد ${TAG} فاطمه`, '/customers?search=')).toEqual(expect.arrayContaining([one.id, two.id]))

    // A deleted customer is never offered; results stay few.
    await prisma.customer.update({ where: { id: abd.id }, data: { deletedAt: new Date() } })
    expect(await find(`عبدالله ${TAG}`)).toEqual([])
    expect((await find('a')).length).toBeLessThanOrEqual(12)
  })

  it('shows every order, merchant order stage and received goods of the customer, with no money', async () => {
    const c = await cust(`${TAG} Context Customer`, `+961 78 ${digits7()}`)
    const m1 = await createMerchant(prisma, { name: uid('m1'), userId: w.owner })
    const m2 = await createMerchant(prisma, { name: uid('m2'), userId: w.owner })
    const o1 = await createCustomerOrder(prisma, { customerId: c.id, description: 'Order one', estimatedGoodsValue: '900.00', goodsCurrencyId: w.usd, userId: w.owner, clientMutationId: uid('o') })
    const o2 = await createCustomerOrder(prisma, { customerId: c.id, description: 'Order two', userId: w.owner, clientMutationId: uid('o') })
    const moPending = await createMerchantOrder(prisma, { customerOrderId: o1.id, merchantId: m1.id, description: 'Shoes', userId: w.owner })
    const moReceived = await createMerchantOrder(prisma, { customerOrderId: o1.id, merchantId: m2.id, description: 'Bags', userId: w.owner })
    const moPartial = await createMerchantOrder(prisma, { customerOrderId: o2.id, merchantId: m1.id, description: 'Coats', userId: w.owner })

    // Weighed goods fill "Bags"; goods without weight make "Coats" partly received.
    const rFull = await createReceiving(prisma, { customerId: c.id, merchantId: m2.id, goodsTypeId: w.goodsType, description: 'bags', parcels: 2, pieces: 6, weightKg: '12.500', goodsInvoiceValue: '400.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'), merchantOrderId: moReceived.id, packageBagNumber: `${TAG}-BAG1` } as never)
    const rNoWeight = await createReceiving(prisma, { customerId: c.id, merchantId: m1.id, goodsTypeId: w.goodsType, description: 'coats', parcels: 1, pieces: 2, goodsInvoiceValue: '300.00', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'), merchantOrderId: moPartial.id } as never)
    await syncMerchantOrderStatus(prisma, moReceived.id)
    await syncMerchantOrderStatus(prisma, moPartial.id)

    const res = await get('turkey', `/customers/${c.id}/receiving-context`)
    expect(res.status).toBe(200)
    const ctx = res.body
    expect(ctx.customer.code).toBe(c.code)
    expect(ctx.orders).toHaveLength(2)
    const mos = ctx.orders.flatMap((o: { merchantOrders: unknown[] }) => o.merchantOrders) as Array<{ id: string; stage: string; received: { receivings: number; pieces: number; weightKg: string | null; missingWeight: number }; receivingNumbers: string[] }>
    const byId = Object.fromEntries(mos.map((m) => [m.id, m]))
    expect(byId[moPending.id].stage).toBe('PENDING')
    expect(byId[moPending.id].received.receivings).toBe(0)
    expect(byId[moReceived.id].stage).toBe('RECEIVED')
    expect(byId[moReceived.id].received).toMatchObject({ receivings: 1, pieces: 6, weightKg: '12.500', missingWeight: 0 })
    expect(byId[moReceived.id].receivingNumbers).toEqual([rFull.receivingNumber])
    expect(byId[moPartial.id].stage).toBe('PARTIALLY_RECEIVED')
    expect(byId[moPartial.id].received.missingWeight).toBe(1)

    const goods = Object.fromEntries((ctx.goods as Array<{ id: string }>).map((g) => [g.id, g])) as Record<string, { stage: string; canConfirmWeight: boolean; packageBagNumber: string | null; shared: boolean }>
    expect(goods[rFull.id]).toMatchObject({ stage: 'WAITING', canConfirmWeight: false, packageBagNumber: `${TAG}-BAG1`, shared: false })
    expect(goods[rNoWeight.id]).toMatchObject({ stage: 'INCOMPLETE', canConfirmWeight: true })
    expect(ctx.summary).toMatchObject({ openOrders: 2, pendingMerchantOrders: 1, partiallyReceived: 1, missingWeight: 1, goodsWaiting: 1 })

    // No money anywhere: not the goods value, the estimate, rates or balances.
    for (const word of ['goodsInvoiceValue', 'estimatedGoodsValue', 'Amount', 'amount', 'balance', 'Rate', 'charge', '900.00', '400.00', '300.00']) {
      expect(res.raw).not.toContain(word)
    }

    // The picker row counts open orders and waiting goods, also without money.
    const look = await get('turkey', `/customers/lookup?q=${encodeURIComponent(c.code)}`)
    expect(look.body.data[0]).toMatchObject({ id: c.id, openOrders: 2, goodsWaiting: 2 })
    expect(look.raw).not.toMatch(/amount|balance|rate/i)
  })

  it('on a shared carton each customer sees only their own lines, and weight is not confirmed from the context', async () => {
    const a = await cust(`${TAG} Shared A`, `+961 79 ${digits7()}`)
    const b = await cust(`${TAG} Shared B`, `+961 79 ${digits7()}`)
    const m = await createMerchant(prisma, { name: uid('ms'), userId: w.owner })
    const r = await createReceiving(prisma, {
      customerId: a.id, merchantId: m.id, goodsTypeId: w.goodsType, description: 'shared carton', parcels: 1, pieces: 5,
      goodsInvoiceValue: '0', goodsCurrencyId: w.usd, createdById: w.turkey, clientMutationId: uid('r'),
      lines: [
        { customerId: a.id, goodsTypeId: w.goodsType, description: `${TAG} A-perfume`, pieces: 2, weightKg: '3.000', goodsInvoiceValue: '50.00', goodsCurrencyId: w.usd },
        { customerId: b.id, goodsTypeId: w.goodsType, description: `${TAG} B-watches`, pieces: 3, goodsInvoiceValue: '70.00', goodsCurrencyId: w.usd },
      ],
    } as never)

    const ca = (await get('turkey', `/customers/${a.id}/receiving-context`)).body
    const ga = ca.goods.find((g: { id: string }) => g.id === r.id)
    expect(ga).toMatchObject({ shared: true, pieces: 2, weightKg: '3.000', canConfirmWeight: false })
    expect(ga.description).toContain('A-perfume')
    expect(JSON.stringify(ca)).not.toContain('B-watches')

    const cb = (await get('turkey', `/customers/${b.id}/receiving-context`)).body
    const gb = cb.goods.find((g: { id: string }) => g.id === r.id)
    expect(gb).toMatchObject({ shared: true, pieces: 3, weightKg: null, canConfirmWeight: false })
    expect(JSON.stringify(cb)).not.toContain('A-perfume')
  })

  it('permissions: Turkey and Owner use both; Lebanon can look up but not read receiving context; a driver neither; unknown customer is 404', async () => {
    const c = await cust(`${TAG} Perm`, `+961 81 ${digits7()}`)
    expect((await get('owner', `/customers/${c.id}/receiving-context`)).status).toBe(200)
    expect((await get('turkey', `/customers/lookup?q=${encodeURIComponent(c.code)}`)).status).toBe(200)
    expect((await get('lebanon', `/customers/lookup?q=${encodeURIComponent(c.code)}`)).status).toBe(200)
    expect((await get('lebanon', `/customers/${c.id}/receiving-context`)).status).toBe(403)
    expect((await get('driver', `/customers/lookup?q=x`)).status).toBe(403)
    expect((await get('driver', `/customers/${c.id}/receiving-context`)).status).toBe(403)
    expect((await get('turkey', '/customers/00000000-0000-4000-8000-000000000000/receiving-context')).status).toBe(404)
    expect((await get('turkey', '/customers/not-a-uuid/receiving-context')).status).toBe(400)
  })
})
