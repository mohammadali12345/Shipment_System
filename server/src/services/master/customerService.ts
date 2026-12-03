import type { Prisma, PrismaClient } from '@prisma/client'
import { formatChosenNumber, nextNumberAvoiding, peekNextFreeNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { getAccountBalance } from '../finance/ledger.js'
import { getAccountBalancesBatch } from '../finance/accountBalance.js'
import { getOutstandingCustomerIds } from '../finance/customerBalance.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { allocateCustomerCredit, leftAtDoor } from '../customer/customerCredit.js'

/** `CURRENT` means every customer that is not archived (Active, On Hold and Blocked). */
export function customerStatusFilter(status?: string): Prisma.CustomerWhereInput['status'] | undefined {
  if (!status) return undefined
  if (status === 'CURRENT') return { not: 'INACTIVE' }
  return status as Prisma.EnumCustomerStatusFilter['equals']
}

export async function listCustomers(
  prisma: PrismaClient,
  input: PaginationParams & {
    search?: string
    status?: string
    areaId?: string
    balanceFilter?: 'outstanding' | 'clear'
    activeOnly?: boolean
  },
) {
  const where: Prisma.CustomerWhereInput = { deletedAt: null }
  if (input.status) {
    where.status = customerStatusFilter(input.status)
  } else if (input.activeOnly) {
    // Hide archived customers only. On Hold / Blocked customers stay selectable so staff can
    // record goods that arrive and see the restriction message when creating a shipment.
    where.status = { not: 'INACTIVE' }
  }
  if (input.areaId) where.areaId = input.areaId
  if (input.search) {
    where.OR = [
      { name: { contains: input.search, mode: 'insensitive' } },
      { code: { contains: input.search, mode: 'insensitive' } },
      { phone: { contains: input.search, mode: 'insensitive' } },
    ]
  }

  if (input.balanceFilter) {
    const outstandingIds = await getOutstandingCustomerIds(prisma)
    if (input.balanceFilter === 'outstanding') {
      where.id = { in: outstandingIds.length ? outstandingIds : ['00000000-0000-0000-0000-000000000000'] }
    } else {
      where.id = outstandingIds.length ? { notIn: outstandingIds } : undefined
    }
  }

  const [total, data] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { createdAt: 'desc' },
      include: {
        area: true,
        defaultCurrency: true,
        account: true,
        _count: {
          select: {
            shipments: { where: { status: { not: 'DELIVERED' } } },
          },
        },
      },
    }),
  ])

  // One query for the balance of every customer on the page.
  const balances = await getAccountBalancesBatch(prisma, data.flatMap((c) => (c.account ? [c.account.id] : [])))
  const enriched = await Promise.all(
    data.map(async (customer) => {
      let balance = '0.00'
      if (customer.account) {
        balance = d(balances.get(customer.account.id)?.balance ?? '0').toFixed(2)
      }
      const { account: _account, _count, ...rest } = customer
      return {
        ...rest,
        balance,
        activeShipments: _count.shipments,
      }
    }),
  )

  return { data: enriched, pagination: paginationMeta(input.page, input.pageSize, total), summary: await getCustomerListSummary(prisma) }
}

export async function getCustomerListSummary(prisma: PrismaClient) {
  const outstandingIds = await getOutstandingCustomerIds(prisma)
  const rows = await prisma.$queryRaw<
    Array<{ code: string; total: string }>
  >`
    SELECT c.code, COALESCE(SUM(le.debit), 0) - COALESCE(SUM(le.credit), 0) AS total
    FROM accounts a
    INNER JOIN ledger_entries le ON le.account_id = a.id
    INNER JOIN currencies c ON c.id = le.currency_id
    WHERE a.customer_id IS NOT NULL
      AND a.type = 'CUSTOMER'
    GROUP BY a.customer_id, le.currency_id, c.code
    HAVING COALESCE(SUM(le.debit), 0) - COALESCE(SUM(le.credit), 0) > 0
  `
  const byCurrency = new Map<string, ReturnType<typeof d>>()
  for (const row of rows) {
    const current = byCurrency.get(row.code) ?? d(0)
    byCurrency.set(row.code, current.plus(row.total))
  }
  const activeCount = await prisma.customer.count({ where: { deletedAt: null, status: 'ACTIVE' } })
  return {
    outstandingCustomerCount: outstandingIds.length,
    outstandingByCurrency: [...byCurrency.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, amount]) => ({ code, amount: money(amount).toFixed(2) })),
    activeCustomers: activeCount,
  }
}

async function ledgerBalancesByCurrency(prisma: PrismaClient, customerId: string) {
  const rows = await prisma.$queryRaw<
    Array<{ currency_id: string; code: string; debit: string; credit: string; balance: string }>
  >`
    SELECT
      le.currency_id,
      c.code,
      COALESCE(SUM(le.debit), 0)::text AS debit,
      COALESCE(SUM(le.credit), 0)::text AS credit,
      (COALESCE(SUM(le.debit), 0) - COALESCE(SUM(le.credit), 0))::text AS balance
    FROM accounts a
    INNER JOIN ledger_entries le ON le.account_id = a.id
    INNER JOIN currencies c ON c.id = le.currency_id
    WHERE a.customer_id = ${customerId}::uuid AND a.type = 'CUSTOMER'
    GROUP BY le.currency_id, c.code
    ORDER BY c.code
  `
  return rows.map((r) => ({
    currencyId: r.currency_id,
    code: r.code,
    debit: money(r.debit).toFixed(2),
    credit: money(r.credit).toFixed(2),
    balance: money(r.balance).toFixed(2),
  }))
}

async function buildLedgerWithRunningBalance(prisma: PrismaClient, customerId: string) {
  const entries = await prisma.ledgerEntry.findMany({
    where: { account: { customerId, type: 'CUSTOMER' } },
    // Same order as the account statement, so the running balance matches it line by line.
    orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    include: { currency: true },
  })

  const runningByCurrency = new Map<string, ReturnType<typeof d>>()
  return entries.map((entry) => {
    const key = entry.currencyId
    const running = runningByCurrency.get(key) ?? d(0)
    const next = running.plus(entry.debit.toString()).minus(entry.credit.toString())
    runningByCurrency.set(key, next)
    return {
      ...entry,
      debit: money(entry.debit.toString()).toFixed(2),
      credit: money(entry.credit.toString()).toFixed(2),
      runningBalance: money(next).toFixed(2),
    }
  }).reverse()
}

export async function getCustomerDetail(prisma: PrismaClient, id: string) {
  const customer = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    include: {
      area: true,
      defaultCurrency: true,
      account: { include: { currency: true } },
      createdBy: { select: { id: true, name: true } },
    },
  })
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)

  const customerCredit = await allocateCustomerCredit(prisma, [id])
  const [shipments, deliveries, receivings, pendingReceivings, collections] = await Promise.all([
    prisma.shipment.findMany({
      where: { customerId: id },
      orderBy: { createdAt: 'desc' },
      include: {
        shippingCurrency: true,
        goodsType: true,
        merchant: true,
        load: { select: { id: true, loadNumber: true } },
      },
    }),
    prisma.delivery.findMany({
      where: { customerId: id },
      orderBy: { createdAt: 'desc' },
      include: { currency: true, driver: true, shipment: { select: { shipmentNumber: true } } },
    }),
    // Customer 360: also shared cartons owned by another customer in which this customer has goods (their own lines).
    prisma.receiving.findMany({
      where: { OR: [{ customerId: id }, { lines: { some: { customerId: id } } }] },
      orderBy: { receivedAt: 'desc' },
      include: {
        merchant: { select: { id: true, code: true, name: true } },
        goodsType: { select: { id: true, name: true } },
        lines: { select: { id: true, customerId: true }, orderBy: { sortOrder: 'asc' } },
      },
    }),
    prisma.receiving.findMany({
      where: {
        status: { in: ['RECEIVED', 'WAITING_FOR_SHIPMENT'] },
        shipment: { is: null },
        // P0-4: also a shared (multi-customer) receiving where this customer has a line without a shipment.
        OR: [
          { customerId: id, lines: { none: { customerId: { not: id } } } },
          { lines: { some: { customerId: id, shipment: { is: null } } } },
        ],
      },
      orderBy: { receivedAt: 'desc' },
      include: {
        merchant: { select: { id: true, code: true, name: true } },
        goodsType: { select: { id: true, name: true } },
        lines: { select: { id: true, customerId: true, pieces: true, weightKg: true, shipment: { select: { id: true } } }, orderBy: { sortOrder: 'asc' } },
      },
    }),
    prisma.collection.findMany({
      where: { customerId: id },
      include: { currency: true },
      orderBy: { collectedAt: 'desc' },
    }),
  ])

  const merchantIdSet = new Set([
    ...shipments.map((s) => s.merchantId),
    ...receivings.map((r) => r.merchantId),
  ])
  const merchants = await prisma.merchant.findMany({ where: { id: { in: [...merchantIdSet] } } })

  const merchantCounts = new Map<string, number>()
  for (const s of shipments) merchantCounts.set(s.merchantId, (merchantCounts.get(s.merchantId) ?? 0) + 1)
  const usualMerchantId = [...merchantCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const usualMerchant = usualMerchantId ? merchants.find((m) => m.id === usualMerchantId) ?? null : null

  const accounts = await prisma.account.findMany({
    where: { customerId: id },
    include: { currency: true },
  })
  const accountSummaries = await Promise.all(
    accounts.map(async (account) => {
      const balance = await getAccountBalance(prisma, account.id)
      return {
        accountId: account.id,
        currency: account.currency,
        debit: balance.debit.toFixed(2),
        credit: balance.credit.toFixed(2),
        balance: balance.balance.toFixed(2),
      }
    }),
  )

  const balancesByCurrency = await ledgerBalancesByCurrency(prisma, id)
  const ledgerEntries = await buildLedgerWithRunningBalance(prisma, id)

  const activeShipments = shipments.filter((s) => s.status !== 'DELIVERED').length
  const totalWeightKg = shipments.reduce((sum, s) => sum.plus(s.weightKg.toString()), d(0)).toFixed(3)

  const shippingDueByCurrency = new Map<string, { currencyId: string; code: string; amount: ReturnType<typeof d> }>()
  for (const delivery of deliveries) {
    const remaining = money(delivery.amountDue.toString()).minus(delivery.amountCollected.toString())
    if (remaining.lte(0)) continue
    const key = delivery.currencyId
    const current = shippingDueByCurrency.get(key) ?? {
      currencyId: key,
      code: delivery.currency.code,
      amount: d(0),
    }
    shippingDueByCurrency.set(key, {
      ...current,
      amount: current.amount.plus(remaining),
    })
  }

  const collectedByCurrency = new Map<string, { currencyId: string; code: string; amount: ReturnType<typeof d> }>()
  for (const col of collections) {
    const key = col.currencyId
    const current = collectedByCurrency.get(key) ?? {
      currencyId: key,
      code: col.currency.code,
      amount: d(0),
    }
    collectedByCurrency.set(key, {
      ...current,
      amount: current.amount.plus(col.amount.toString()),
    })
  }

  const customerAudit = await prisma.auditLog.findMany({
    where: { entityType: 'Customer', entityId: id },
    orderBy: { createdAt: 'desc' },
    take: 10,
    include: { user: { select: { id: true, name: true } } },
  })

  return {
    ...customer,
    merchantsUsed: merchants,
    usualMerchant,
    accountSummaries,
    balancesByCurrency,
    summary: {
      activeShipments,
      totalWeightKg,
      shippingDueByCurrency: [...shippingDueByCurrency.values()].map((v) => ({
        currencyId: v.currencyId,
        code: v.code,
        amount: money(v.amount).toFixed(2),
      })),
      collectedByCurrency: [...collectedByCurrency.values()].map((v) => ({
        currencyId: v.currencyId,
        code: v.code,
        amount: money(v.amount).toFixed(2),
      })),
      balancesByCurrency,
    },
    receivings: receivings.map(({ lines, ...r }) => ({
      ...r,
      sharedCarton: lines.some((l) => l.customerId !== id) || (r.customerId !== id && lines.length > 0),
      ownLineIds: lines.filter((l) => l.customerId === id).map((l) => l.id),
    })),
    pendingReceivings,
    /** Customer credit not yet used (deposits, overpayments, credit-note or refund excess), per currency. */
    unusedCredit: [...customerCredit.unused.entries()].map(([k, v]) => ({ currencyId: k.split('|')[1], amount: v.toFixed(2) })),
    shipments,
    deliveries: deliveries.map((d) => {
      const credit = customerCredit.byDelivery.get(d.id)
      const office = credit?.office ?? money(0)
      return {
        ...d,
        amountDue: money(d.amountDue.toString()).toFixed(2),
        amountCollected: money(d.amountCollected.toString()).toFixed(2),
        remaining: money(d.amountDue.toString()).minus(d.amountCollected.toString()).toFixed(2),
        // P0-2: shipping paid at the office and what is still to collect at the door.
        officeCredit: office.toFixed(2),
        depositCredit: (credit?.deposit ?? money(0)).toFixed(2),
        remainingAtDoor: leftAtDoor(d, credit).toFixed(2),
      }
    }),
    collections: collections.map((c) => ({
      ...c,
      amount: money(c.amount.toString()).toFixed(2),
    })),
    ledgerEntries,
    activity: customerAudit,
  }
}

export async function previewCustomerCode(prisma: PrismaClient) {
  return peekNextFreeNumber(prisma, 'customer', 'C-', 3, async (c) => (await prisma.customer.count({ where: { code: c } })) > 0)
}

/** Is this hand-chosen number free? Used by the create form while the Admin types. */
export async function checkCustomerCodeNumber(prisma: PrismaClient, value: number) {
  const code = await formatChosenNumber(prisma, 'customer', 'C-', 3, value)
  const existing = await prisma.customer.findFirst({ where: { code }, select: { name: true } })
  return { code, available: !existing, usedBy: existing?.name ?? null }
}

function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '')
}

export async function findCustomerDuplicates(
  prisma: PrismaClient,
  input: { phone?: string; name?: string; excludeId?: string },
) {
  const exclude = input.excludeId ? { not: input.excludeId } : undefined
  const baseWhere: Prisma.CustomerWhereInput = { deletedAt: null, id: exclude }

  const phoneMatches: Array<{ id: string; code: string; name: string; phone: string }> = []
  if (input.phone?.trim()) {
    const digits = normalizePhoneDigits(input.phone)
    const rows = await prisma.customer.findMany({
      where: baseWhere,
      select: { id: true, code: true, name: true, phone: true, secondaryPhone: true, whatsApp: true },
      take: 200,
    })
    for (const row of rows) {
      const fields = [row.phone, row.secondaryPhone, row.whatsApp].filter(Boolean) as string[]
      if (fields.some((f) => normalizePhoneDigits(f) === digits && digits.length >= 6)) {
        phoneMatches.push({ id: row.id, code: row.code, name: row.name, phone: row.phone })
      }
    }
  }

  const similarNames: Array<{ id: string; code: string; name: string; phone: string }> = []
  const nameTrim = input.name?.trim() ?? ''
  if (nameTrim.length >= 3) {
    const rows = await prisma.customer.findMany({
      where: {
        ...baseWhere,
        name: { contains: nameTrim.slice(0, Math.min(nameTrim.length, 24)), mode: 'insensitive' },
      },
      select: { id: true, code: true, name: true, phone: true },
      take: 8,
    })
    for (const row of rows) {
      if (row.name.toLowerCase() === nameTrim.toLowerCase()) similarNames.push(row)
      else if (!phoneMatches.some((p) => p.id === row.id)) similarNames.push(row)
    }
  }

  return { phoneMatches, similarNames }
}

export async function getCustomerDeleteEligibility(prisma: PrismaClient, id: string) {
  const customer = await prisma.customer.findFirst({ where: { id, deletedAt: null } })
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)

  const [shipments, receivings, deliveries, collections, ledgerCount] = await Promise.all([
    prisma.shipment.count({ where: { customerId: id } }),
    prisma.receiving.count({ where: { customerId: id } }),
    prisma.delivery.count({ where: { customerId: id } }),
    prisma.collection.count({ where: { customerId: id } }),
    prisma.ledgerEntry.count({ where: { account: { customerId: id, type: 'CUSTOMER' } } }),
  ])

  const blockers: string[] = []
  if (shipments) blockers.push(`${shipments} shipment(s)`)
  if (receivings) blockers.push(`${receivings} receiving(s)`)
  if (deliveries) blockers.push(`${deliveries} delivery(s)`)
  if (collections) blockers.push(`${collections} collection(s)`)
  if (ledgerCount) blockers.push(`${ledgerCount} ledger entry(ies)`)

  return {
    canHardDelete: blockers.length === 0,
    blockers,
    suggestArchive: blockers.length > 0,
  }
}

export async function deleteCustomerSafe(prisma: PrismaClient, id: string, userId: string) {
  const eligibility = await getCustomerDeleteEligibility(prisma, id)
  if (!eligibility.canHardDelete) {
    throw new AppError(
      'CUSTOMER_DELETE_BLOCKED',
      `Cannot delete this customer because they have ${eligibility.blockers.join(', ')}. Archive the customer instead.`,
      409,
      { blockers: eligibility.blockers },
    )
  }

  const customer = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    include: { account: true },
  })
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)

  await prisma.$transaction(async (tx) => {
    if (customer.account) {
      await tx.account.delete({ where: { id: customer.account.id } })
    }
    await tx.customer.delete({ where: { id } })
  })

  await writeAudit(prisma, {
    userId,
    action: 'DELETE',
    entityType: 'Customer',
    entityId: id,
    beforeJson: customer,
  })
}

export async function createCustomer(
  prisma: PrismaClient,
  input: {
    name: string
    phone: string
    address?: string
    areaId?: string
    paymentTerms?: string
    goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'
    airShippingRatePerKg?: string
    seaShippingRatePerKg?: string
    landShippingRatePerKg?: string
    notes?: string
    paymentRule?: 'PAY_BEFORE_RELEASE' | 'PAY_ON_DELIVERY' | 'PAY_LATER' | 'PARTIAL_ALLOWED'
    creditLimit?: string | null
    paymentDueDays?: number | null
    /** True when the user may set payment rules and credit limits. */
    canManageRules?: boolean
    /** A number chosen by hand (Admin only). Leave empty for automatic numbering. */
    codeNumber?: number
    /** True when the user may choose the customer number. */
    canChooseCode?: boolean
    userId: string
    clientMutationId?: string
  },
) {
  if (input.codeNumber !== undefined && !input.canChooseCode) {
    throw new AppError('FORBIDDEN', 'Only an Admin can choose a customer number.', 403)
  }
  const setsRules =
    (input.paymentRule != null && input.paymentRule !== 'PAY_ON_DELIVERY')
    || input.creditLimit != null
    || input.paymentDueDays != null
  if (setsRules && !input.canManageRules) {
    throw new AppError('FORBIDDEN', 'You are not allowed to set payment rules or credit limits.', 403)
  }
  try {
    return await prisma.$transaction(async (tx) => {
      if (input.clientMutationId) {
        const existing = await tx.customer.findUnique({ where: { clientMutationId: input.clientMutationId } })
        if (existing) return existing
      }

      const taken = async (c: string) => (await tx.customer.count({ where: { code: c } })) > 0
      let code: string
      if (input.codeNumber !== undefined) {
        code = await formatChosenNumber(tx, 'customer', 'C-', 3, input.codeNumber)
        if (await taken(code)) throw new AppError('CODE_TAKEN', `The customer number ${code} is already used. Choose another number.`, 409)
      } else {
        code = await nextNumberAvoiding(tx, 'customer', 'C-', 3, taken)
      }
      const currencyId = (await tx.currency.findFirstOrThrow({ where: { code: 'USD' } })).id
      const customer = await tx.customer.create({
        data: {
          code,
          name: input.name,
          phone: input.phone,
          address: input.address,
          areaId: input.areaId,
          defaultCurrencyId: currencyId,
          paymentTerms: input.paymentTerms,
          goodsPaymentArrangement: input.goodsPaymentArrangement,
          paymentRule: input.paymentRule,
          creditLimit: input.creditLimit ? money(input.creditLimit).toFixed(2) : undefined,
          paymentDueDays: input.paymentDueDays ?? undefined,
          airShippingRatePerKg: input.airShippingRatePerKg
            ? money(input.airShippingRatePerKg).toFixed(4)
            : undefined,
          landShippingRatePerKg: input.landShippingRatePerKg ? money(input.landShippingRatePerKg).toFixed(4) : null,
          seaShippingRatePerKg: input.seaShippingRatePerKg
            ? money(input.seaShippingRatePerKg).toFixed(4)
            : undefined,
          notes: input.notes,
          createdById: input.userId,
          clientMutationId: input.clientMutationId,
        },
      })
      await tx.account.create({ data: { type: 'CUSTOMER', customerId: customer.id, currencyId } })

      await writeAudit(prisma, {
        userId: input.userId,
        action: 'CREATE',
        entityType: 'Customer',
        entityId: customer.id,
        afterJson: customer,
      })

      return customer
    })
  } catch (error) {
    // Concurrent retries: unique client_mutation_id is the final protection.
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : ''
    // P2002 = unique key conflict; P2034 = write conflict / deadlock. Both mean another
    // concurrent transaction created the same record. That transaction may not have committed yet,
    // so we retry findUnique with exponential back-off until it becomes visible.
    if (input.clientMutationId && (code === 'P2002' || code === 'P2034')) {
      for (let attempt = 0; attempt < 5; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 50 * attempt))
        const existing = await prisma.customer.findUnique({ where: { clientMutationId: input.clientMutationId } })
        if (existing) return existing
      }
    }
    throw error
  }
}

export async function updateCustomer(
  prisma: PrismaClient,
  id: string,
  input: Partial<{
    name: string
    companyName: string | null
    phone: string
    secondaryPhone: string | null
    whatsApp: string | null
    email: string | null
    address: string | null
    city: string | null
    country: string | null
    locationNotes: string | null
    areaId: string | null
    defaultCurrencyId: string | null
    preferredShippingMethod: 'AIR' | 'SEA' | 'LAND' | null
    paymentTerms: string | null
    goodsPaymentArrangement: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT' | null
    airShippingRatePerKg: string | null
    seaShippingRatePerKg: string | null
    landShippingRatePerKg?: string | null
    notes: string | null
    internalNotes: string | null
    status: 'ACTIVE' | 'INACTIVE' | 'ON_HOLD' | 'BLOCKED'
    statusReason: string | null
    paymentRule: 'PAY_BEFORE_RELEASE' | 'PAY_ON_DELIVERY' | 'PAY_LATER' | 'PARTIAL_ALLOWED'
    creditLimit: string | null
    paymentDueDays: number | null
  }> & { userId: string; canManageRules?: boolean },
) {
  const before = await prisma.customer.findFirst({ where: { id, deletedAt: null } })
  if (!before) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)

  const { userId, canManageRules, airShippingRatePerKg, seaShippingRatePerKg, landShippingRatePerKg, creditLimit, ...rest } = input

  // Rules that protect the business can only be changed by someone authorised to approve exceptions.
  const changesRule =
    (rest.paymentRule !== undefined && rest.paymentRule !== before.paymentRule)
    || (rest.paymentDueDays !== undefined && rest.paymentDueDays !== before.paymentDueDays)
    || (creditLimit !== undefined && (creditLimit == null ? null : money(creditLimit).toFixed(2)) !== (before.creditLimit?.toFixed(2) ?? null))
  const liftsRestriction =
    rest.status === 'ACTIVE' && (before.status === 'ON_HOLD' || before.status === 'BLOCKED')
  // Archiving a held or blocked customer would let them be restored as Active later.
  const archivesRestricted =
    rest.status === 'INACTIVE' && (before.status === 'ON_HOLD' || before.status === 'BLOCKED')
  if ((changesRule || liftsRestriction || archivesRestricted) && !canManageRules) {
    throw new AppError('FORBIDDEN', 'You are not allowed to change payment rules, credit limits or lift a hold or block.', 403)
  }
  const restricts = rest.status === 'ON_HOLD' || rest.status === 'BLOCKED'
  if (restricts && rest.status !== before.status && (rest.statusReason ?? '').trim().length < 3) {
    throw new AppError('REASON_REQUIRED', 'Give a reason for putting this customer On Hold or Blocked.', 422)
  }

  const data: Prisma.CustomerUpdateInput = { ...rest }
  if (rest.status === 'ACTIVE') data.statusReason = null
  if (creditLimit !== undefined) {
    data.creditLimit = creditLimit == null || creditLimit === '' ? null : money(creditLimit).toFixed(2)
  }
  if (airShippingRatePerKg !== undefined) {
    data.airShippingRatePerKg = airShippingRatePerKg == null ? null : money(airShippingRatePerKg).toFixed(4)
  }
  if (landShippingRatePerKg !== undefined) {
    data.landShippingRatePerKg = landShippingRatePerKg == null ? null : money(landShippingRatePerKg).toFixed(4)
  }
  if (seaShippingRatePerKg !== undefined) {
    data.seaShippingRatePerKg = seaShippingRatePerKg == null ? null : money(seaShippingRatePerKg).toFixed(4)
  }
  const customer = await prisma.customer.update({ where: { id }, data })

  await writeAudit(prisma, {
    userId,
    action: 'UPDATE',
    entityType: 'Customer',
    entityId: id,
    beforeJson: before,
    afterJson: customer,
  })

  return customer
}
