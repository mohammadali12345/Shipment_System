import type { Prisma, PrismaClient } from '@prisma/client'
import type { Permission } from '../../auth/permissions.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { businessDate, expenseDayFilter } from '../../utils/businessDay.js'
import { customerTransferFees, transferFeeIncome } from './transferFees.js'
import { getAccountBalancesBatch } from '../finance/accountBalance.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'

/**
 * Owner decision X1a (27 Nov 2026): commission given back with goods refunds reduces commission earned, and extra cash
 * found at an approved count is other income. (Company losses — cash shortages, driver shortages and goods refunds
 * written off — are Expense records, so they are already in expenses.) Rows per currency and, for the monthly report,
 * per business month.
 */
/** The business month (Asia/Beirut) of an instant, "YYYY-MM". */
const businessMonth = (at: Date) => businessDate(at).slice(0, 7)

async function profitAdjustments(prisma: PrismaClient, occurredAt: Prisma.DateTimeFilter | undefined, currencyId: string | undefined) {
  const customerFees = (await customerTransferFees(prisma, occurredAt)).filter((f) => !currencyId || f.currencyId === currencyId)
  const feeIncome = await transferFeeIncome(prisma, occurredAt, currencyId)
  const [refunds, overages] = await Promise.all([
    prisma.goodsReturnSettlement.findMany({
      where: { reversedAt: null, commissionAmount: { gt: 0 }, ...(occurredAt ? { occurredAt } : {}), ...(currencyId ? { goodsReturn: { currencyId } } : {}) },
      select: { occurredAt: true, commissionAmount: true, goodsReturn: { select: { currencyId: true } } },
    }),
    prisma.ledgerEntry.findMany({
      where: { referenceType: 'CASH_COUNT', debit: { gt: 0 }, reversesEntryId: null, reversalId: null, account: { type: 'INTERNAL' }, ...(occurredAt ? { occurredAt } : {}), ...(currencyId ? { currencyId } : {}) },
      select: { occurredAt: true, debit: true, currencyId: true },
    }),
  ])
  return {
    commissionRefunds: refunds.map((r) => ({ at: r.occurredAt, currencyId: r.goodsReturn.currencyId, amount: money(r.commissionAmount.toString()) })),
    otherIncome: overages.map((o) => ({ at: o.occurredAt, currencyId: o.currencyId, amount: money(o.debit.toString()) })),
    customerTransferFees: customerFees,
    transferFeeIncome: feeIncome,
  }
}

export interface ReportFilters {
  dateFrom?: Date
  dateTo?: Date
  currencyId?: string
  driverId?: string
  customerId?: string
  category?: string
}

function assertReportAccess(permissions: Permission[], reportKey: string) {
  if (reportKey === 'company-profit') {
    if (!permissions.includes('reports:profit')) {
      throw new AppError('FORBIDDEN', 'You do not have permission to view company profit.', 403)
    }
    return
  }
  const financeReports = [
    'load-profit',
    'customer-balances',
    'driver-collections',
    'expenses',
    'outstanding',
    'merchant-activity',
    'merchant-detail',
    'regional-expenses',
    'monthly-profit',
  ]
  if (financeReports.includes(reportKey) && !permissions.includes('finance:sensitive')) {
    throw new AppError('FORBIDDEN', 'You do not have permission to view this report.', 403)
  }
}

async function computeLoadProfitRows(prisma: PrismaClient) {
  const loads = await prisma.load.findMany({
    include: {
      shipments: { include: { shippingCurrency: true } },
      // reversed expenses are shown elsewhere but never counted
      expenses: { where: { reversedAt: null }, include: { currency: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })

  return loads.flatMap((load) => {
    const revenueByCode = new Map<string, ReturnType<typeof money>>()
    for (const s of load.shipments) {
      const code = s.shippingCurrency.code
      revenueByCode.set(code, (revenueByCode.get(code) ?? money(0)).plus(s.finalShippingCharge.toString()))
    }
    const expenseByCode = new Map<string, ReturnType<typeof money>>()
    for (const e of load.expenses) {
      const code = e.currency.code
      expenseByCode.set(code, (expenseByCode.get(code) ?? money(0)).plus(e.amount.toString()))
    }
    const codes = new Set([...revenueByCode.keys(), ...expenseByCode.keys()])
    return [...codes].map((code) => ({
      label: load.loadNumber,
      currency: code,
      revenue: (revenueByCode.get(code) ?? money(0)).toFixed(2),
      expenses: (expenseByCode.get(code) ?? money(0)).toFixed(2),
      profit: (revenueByCode.get(code) ?? money(0)).minus(expenseByCode.get(code) ?? money(0)).toFixed(2),
    }))
  })
}

export async function getReport(
  prisma: PrismaClient,
  reportKey: string,
  filters: ReportFilters,
  permissions: Permission[],
  pagination: PaginationParams,
) {
  assertReportAccess(permissions, reportKey)

  switch (reportKey) {
    case 'load-profit':
      return { data: await computeLoadProfitRows(prisma), pagination: paginationMeta(1, 100, 0) }

    case 'customer-balances': {
      const accounts = await prisma.account.findMany({
        where: { type: 'CUSTOMER', customer: { deletedAt: null } },
        include: { currency: true, customer: true },
      })
      const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
      const data = accounts
        .map((a) => ({
          label: a.customer ? `${a.customer.name} (${a.customer.code})` : '—',
          currency: a.currency.code,
          value: balances.get(a.id)?.balance ?? '0.00',
        }))
        .filter((r) => money(r.value).gt(0))
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    case 'driver-collections': {
      const accounts = await prisma.account.findMany({
        where: { type: 'DRIVER' },
        include: { currency: true, driver: true },
      })
      const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
      const data = accounts.map((a) => ({
        label: a.driver?.name ?? '—',
        currency: a.currency.code,
        value: balances.get(a.id)?.balance ?? '0.00',
      }))
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    case 'expenses': {
      const where: Prisma.ExpenseWhereInput = { reversedAt: null }
      if (filters.dateFrom || filters.dateTo) {
        where.expenseDate = expenseDayFilter({ gte: filters.dateFrom, lte: filters.dateTo })
      }
      if (filters.category) where.category = filters.category as Prisma.EnumExpenseCategoryFilter['equals']
      if (filters.currencyId) where.currencyId = filters.currencyId
      const expenses = await prisma.expense.findMany({
        where,
        include: {
          currency: true,
          categoryDef: { select: { name: true } },
          createdBy: { select: { name: true } },
        },
        orderBy: { expenseDate: 'desc' },
        skip: pagination.skip,
        take: pagination.take,
      })
      const total = await prisma.expense.count({ where })
      return {
        data: expenses.map((e) => ({
          label: e.expenseNumber,
          date: e.expenseDate.toISOString().slice(0, 10),
          office: e.office,
          expenseType: e.expenseType ?? 'VARIABLE',
          category: e.categoryDef?.name ?? e.category,
          description: e.description ?? '—',
          currency: e.currency.code,
          value: money(e.amount.toString()).toFixed(2),
          reference: e.reference ?? '—',
          recordedBy: e.createdBy?.name ?? '—',
        })),
        pagination: paginationMeta(pagination.page, pagination.pageSize, total),
      }
    }

    case 'air-vs-sea': {
      const [air, sea, land] = await Promise.all([
        prisma.shipment.count({ where: { method: 'AIR' } }),
        prisma.shipment.count({ where: { method: 'SEA' } }),
        prisma.shipment.count({ where: { method: 'LAND' } }),
      ])
      return {
        data: [
          { label: 'Air Shipments', value: String(air) },
          { label: 'Sea Shipments', value: String(sea) },
          { label: 'Land Shipments', value: String(land) },
        ],
        pagination: paginationMeta(1, 3, 3),
      }
    }

    case 'monthly-shipping': {
      const where: Prisma.ShipmentWhereInput = {}
      if (filters.dateFrom || filters.dateTo) {
        where.createdAt = {}
        if (filters.dateFrom) where.createdAt.gte = filters.dateFrom
        if (filters.dateTo) where.createdAt.lte = filters.dateTo
      }
      const [shipmentCount, activeCustomers] = await Promise.all([
        prisma.shipment.count({ where }),
        prisma.customer.count({ where: { status: 'ACTIVE', deletedAt: null } }),
      ])
      return {
        data: [
          { label: 'Shipments in Range', value: String(shipmentCount) },
          { label: 'Active Customers', value: String(activeCustomers) },
        ],
        pagination: paginationMeta(1, 2, 2),
      }
    }

    case 'outstanding': {
      const accounts = await prisma.account.findMany({
        include: { currency: true, customer: true, merchant: true, driver: true, employee: true },
      })
      const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
      const data = accounts
        .map((a) => {
          const name = a.customer?.name ?? a.merchant?.name ?? a.driver?.name ?? a.employee?.name ?? '—'
          const code = a.customer?.code ?? a.merchant?.code ?? a.driver?.code ?? a.employee?.code ?? '—'
          return {
            label: `${name} (${code})`,
            currency: a.currency.code,
            value: balances.get(a.id)?.balance ?? '0.00',
          }
        })
        .filter((r) => money(r.value).gt(0))
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    case 'company-profit': {
      // Definitions (see docs/FINANCIAL_DEFINITIONS.md):
      //  Shipping collected = company revenue (cash basis): delivery collections plus customer
      //                       payments marked "Shipping".
      //  Goods collected    = money for merchants. Pass-through, never revenue.
      //  Commission earned  = commission on goods the company funded, counted when the funding was posted
      //                       (earned), not when the customer pays it. Kept as its own line.
      //  Transfer fees      = fee charged to customers for sending their money outside, counted when charged.
      //                       What the transfer costs the company is an expense of its own.
      //  Unclassified       = older customer payments with no purpose recorded. Shown, not counted.
      //  Expenses           = operating expenses only. Advances, driver cash, merchant payments
      //                       and transfers are balances, not expenses.
      const occurredAt: Prisma.DateTimeFilter | undefined =
        filters.dateFrom || filters.dateTo
          ? { ...(filters.dateFrom ? { gte: filters.dateFrom } : {}), ...(filters.dateTo ? { lte: filters.dateTo } : {}) }
          : undefined

      const expWhere: Prisma.ExpenseWhereInput = { reversedAt: null }
      if (occurredAt) expWhere.expenseDate = expenseDayFilter(occurredAt as { gte?: Date; lte?: Date })
      if (filters.currencyId) expWhere.currencyId = filters.currencyId

      const [ledgerRows, expenseRows, currencies] = await Promise.all([
        prisma.ledgerEntry.groupBy({
          by: ['currencyId', 'type', 'appliesTo'],
          where: {
            account: { type: 'CUSTOMER' },
            type: { in: ['SHIPPING_CHARGE', 'COLLECTION', 'PAYMENT', 'COMMISSION'] },
            ...(occurredAt ? { occurredAt } : {}),
            ...(filters.currencyId ? { currencyId: filters.currencyId } : {}),
          },
          _sum: { debit: true, credit: true },
        }),
        prisma.expense.groupBy({
          by: ['currencyId', 'office'],
          where: expWhere,
          _sum: { amount: true },
        }),
        prisma.currency.findMany(),
      ])
      const codeById = new Map(currencies.map((c) => [c.id, c.code]))

      const add = (map: Map<string, ReturnType<typeof money>>, id: string, amount: string | undefined) => {
        map.set(id, (map.get(id) ?? money(0)).plus(amount ?? '0'))
      }
      const netOf = (positive: string | undefined, negative: string | undefined) => money(positive ?? '0').minus(negative ?? '0').toString()
      const billed = new Map<string, ReturnType<typeof money>>()
      const shippingCollected = new Map<string, ReturnType<typeof money>>()
      const goodsCollected = new Map<string, ReturnType<typeof money>>()
      const commissionEarned = new Map<string, ReturnType<typeof money>>()
      const unclassified = new Map<string, ReturnType<typeof money>>()
      for (const row of ledgerRows) {
        const debit = row._sum.debit?.toString()
        const credit = row._sum.credit?.toString()
        if (row.type === 'SHIPPING_CHARGE') add(billed, row.currencyId, debit)
        else if (row.type === 'COMMISSION') add(commissionEarned, row.currencyId, netOf(debit, credit))
        else if (row.type === 'COLLECTION') add(shippingCollected, row.currencyId, netOf(credit, debit))
        else if (row.type === 'PAYMENT') {
          // Net of reversals: a reversed payment comes back as a debit of the same kind.
          if (row.appliesTo === 'SHIPPING') add(shippingCollected, row.currencyId, netOf(credit, debit))
          else if (row.appliesTo === 'GOODS') add(goodsCollected, row.currencyId, netOf(credit, debit))
          else add(unclassified, row.currencyId, netOf(credit, debit))
        }
      }

      const adj = await profitAdjustments(prisma, occurredAt, filters.currencyId)
      const commissionRefunds = new Map<string, ReturnType<typeof money>>()
      const otherIncome = new Map<string, ReturnType<typeof money>>()
      for (const r of adj.commissionRefunds) add(commissionRefunds, r.currencyId, r.amount.toString())
      for (const o of adj.otherIncome) add(otherIncome, o.currencyId, o.amount.toString())
      const transferFeesEarned = new Map<string, ReturnType<typeof money>>()
      for (const f of adj.transferFeeIncome) add(transferFeesEarned, f.currencyId, f.amount.toString())
      for (const f of adj.customerTransferFees) add(shippingCollected, f.currencyId, f.amount.negated().toString())

      const turkeyByCurrency = new Map<string, ReturnType<typeof money>>()
      const lebanonByCurrency = new Map<string, ReturnType<typeof money>>()
      const totalExpByCurrency = new Map<string, ReturnType<typeof money>>()
      for (const row of expenseRows) {
        const amt = row._sum.amount?.toString()
        add(totalExpByCurrency, row.currencyId, amt)
        if (row.office === 'TURKEY') add(turkeyByCurrency, row.currencyId, amt)
        else if (row.office === 'LEBANON') add(lebanonByCurrency, row.currencyId, amt)
      }

      const currencyIds = new Set([
        ...billed.keys(),
        ...shippingCollected.keys(),
        ...goodsCollected.keys(),
        ...commissionEarned.keys(),
        ...transferFeesEarned.keys(),
        ...unclassified.keys(),
        ...totalExpByCurrency.keys(),
        ...commissionRefunds.keys(),
        ...otherIncome.keys(),
      ])
      if (filters.currencyId) currencyIds.add(filters.currencyId)

      const zero = money(0)
      const data = [...currencyIds].map((currencyId) => {
        const revenue = shippingCollected.get(currencyId) ?? zero
        const refunded = commissionRefunds.get(currencyId) ?? zero
        const commission = money((commissionEarned.get(currencyId) ?? zero).minus(refunded))
        const transferFees = transferFeesEarned.get(currencyId) ?? zero
        const other = otherIncome.get(currencyId) ?? zero
        const totalExpenses = totalExpByCurrency.get(currencyId) ?? zero
        return {
          label: 'Company',
          currency: codeById.get(currencyId) ?? '?',
          shippingCharged: (billed.get(currencyId) ?? zero).toFixed(2),
          shippingCollected: revenue.toFixed(2),
          goodsCollected: (goodsCollected.get(currencyId) ?? zero).toFixed(2),
          commissionEarned: commission.toFixed(2),
          commissionRefunded: refunded.toFixed(2),
          transferFeesEarned: transferFees.toFixed(2),
          otherIncome: other.toFixed(2),
          unclassifiedPayments: (unclassified.get(currencyId) ?? zero).toFixed(2),
          turkeyExpenses: (turkeyByCurrency.get(currencyId) ?? zero).toFixed(2),
          lebanonExpenses: (lebanonByCurrency.get(currencyId) ?? zero).toFixed(2),
          expenses: totalExpenses.toFixed(2),
          profit: revenue.plus(commission).plus(transferFees).plus(other).minus(totalExpenses).toFixed(2),
        }
      })

      data.sort((a, b) => a.currency.localeCompare(b.currency))
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    case 'regional-expenses': {
      const where: Prisma.ExpenseWhereInput = { reversedAt: null }
      if (filters.dateFrom || filters.dateTo) {
        where.expenseDate = expenseDayFilter({ gte: filters.dateFrom, lte: filters.dateTo })
      }
      const rows = await prisma.expense.groupBy({
        by: ['office', 'currencyId', 'expenseType'],
        where,
        _sum: { amount: true },
      })
      const currencies = await prisma.currency.findMany({
        where: { id: { in: rows.map((r) => r.currencyId) } },
      })
      const codeMap = new Map(currencies.map((c) => [c.id, c.code]))
      const data = rows.map((row) => ({
        label: row.office,
        expenseType: row.expenseType,
        currency: codeMap.get(row.currencyId) ?? '?',
        value: money(row._sum.amount?.toString() ?? '0').toFixed(2),
      }))
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    case 'monthly-profit': {
      const occurredAt: Prisma.DateTimeFilter | undefined =
        filters.dateFrom || filters.dateTo
          ? { ...(filters.dateFrom ? { gte: filters.dateFrom } : {}), ...(filters.dateTo ? { lte: filters.dateTo } : {}) }
          : undefined

      const expWhere: Prisma.ExpenseWhereInput = { reversedAt: null }
      if (occurredAt) expWhere.expenseDate = expenseDayFilter(occurredAt as { gte?: Date; lte?: Date })
      if (filters.currencyId) expWhere.currencyId = filters.currencyId

      // Monthly shipping collected + commission (aggregated per month per currency)
      const ledgerRows = await prisma.ledgerEntry.findMany({
        where: {
          account: { type: 'CUSTOMER' },
          type: { in: ['COLLECTION', 'PAYMENT', 'COMMISSION'] },
          ...(occurredAt ? { occurredAt } : {}),
          ...(filters.currencyId ? { currencyId: filters.currencyId } : {}),
        },
        select: { occurredAt: true, currencyId: true, type: true, appliesTo: true, credit: true, debit: true },
      })

      const expenseRows = await prisma.expense.findMany({
        where: expWhere,
        select: { expenseDate: true, currencyId: true, office: true, amount: true },
      })

      const currencies = await prisma.currency.findMany()
      const codeById = new Map(currencies.map((c) => [c.id, c.code]))

      type MonthKey = string  // "YYYY-MM"
      type CurKey = string
      const key = (month: MonthKey, cur: CurKey) => `${month}||${cur}`

      const shippingMap = new Map<string, ReturnType<typeof money>>()
      const turkeyMap = new Map<string, ReturnType<typeof money>>()
      const lebanonMap = new Map<string, ReturnType<typeof money>>()
      const totalExpMap = new Map<string, ReturnType<typeof money>>()

      const add = (map: Map<string, ReturnType<typeof money>>, k: string, amt: string) => {
        map.set(k, (map.get(k) ?? money(0)).plus(amt))
      }

      for (const row of ledgerRows) {
        const month = businessMonth(row.occurredAt)
        const k = key(month, row.currencyId)
        const credit = row.credit?.toString() ?? '0'
        const debit = row.debit?.toString() ?? '0'
        if (row.type === 'COLLECTION') add(shippingMap, k, money(credit).minus(debit).toString())
        else if (row.type === 'PAYMENT' && row.appliesTo === 'SHIPPING') add(shippingMap, k, money(credit).minus(debit).toString())
        else if (row.type === 'COMMISSION') add(shippingMap, k, money(debit).minus(credit).toString())
      }

      const adj = await profitAdjustments(prisma, occurredAt, filters.currencyId)
      const refundMap = new Map<string, ReturnType<typeof money>>()
      const otherMap = new Map<string, ReturnType<typeof money>>()
      for (const r of adj.commissionRefunds) add(refundMap, key(businessMonth(r.at), r.currencyId), r.amount.toString())
      for (const o of adj.otherIncome) add(otherMap, key(businessMonth(o.at), o.currencyId), o.amount.toString())
      for (const f of adj.transferFeeIncome) add(shippingMap, key(businessMonth(f.at), f.currencyId), f.amount.toString())
      for (const f of adj.customerTransferFees) add(shippingMap, key(businessMonth(f.at), f.currencyId), f.amount.negated().toString())

      for (const row of expenseRows) {
        const month = row.expenseDate.toISOString().slice(0, 7)
        const k = key(month, row.currencyId)
        const amt = row.amount.toString()
        add(totalExpMap, k, amt)
        if (row.office === 'TURKEY') add(turkeyMap, k, amt)
        else if (row.office === 'LEBANON') add(lebanonMap, k, amt)
      }

      const allKeys = new Set([...shippingMap.keys(), ...totalExpMap.keys(), ...refundMap.keys(), ...otherMap.keys()])
      const zero = money(0)
      const data = [...allKeys].map((k) => {
        const [month, currencyId] = k.split('||')
        const refunded = refundMap.get(k) ?? zero
        const other = otherMap.get(k) ?? zero
        const income = money((shippingMap.get(k) ?? zero).minus(refunded).plus(other))
        const expenses = totalExpMap.get(k) ?? zero
        return {
          label: month,
          currency: codeById.get(currencyId) ?? '?',
          shippingCollected: income.toFixed(2),
          commissionRefunded: refunded.toFixed(2),
          otherIncome: other.toFixed(2),
          turkeyExpenses: (turkeyMap.get(k) ?? zero).toFixed(2),
          lebanonExpenses: (lebanonMap.get(k) ?? zero).toFixed(2),
          expenses: expenses.toFixed(2),
          profit: income.minus(expenses).toFixed(2),
        }
      })
      data.sort((a, b) => a.label.localeCompare(b.label) || a.currency.localeCompare(b.currency))
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    case 'merchant-activity': {
      const merchants = await prisma.merchant.findMany({
        include: { account: { include: { currency: true } } },
      })
      const balances = await getAccountBalancesBatch(
        prisma,
        merchants.filter((m) => m.account).map((m) => m.account!.id),
      )
      const data = await Promise.all(
        merchants.map(async (m) => ({
          label: m.name,
          currency: m.account?.currency.code ?? 'USD',
          value: m.account ? balances.get(m.account.id)?.balance ?? '0.00' : '0.00',
          extra: String(await prisma.shipment.count({ where: { merchantId: m.id } })),
        })),
      )
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    case 'turkey-receivings': {
      const where: Prisma.ReceivingWhereInput = {}
      if (filters.dateFrom || filters.dateTo) {
        where.receivedAt = {}
        if (filters.dateFrom) where.receivedAt.gte = filters.dateFrom
        if (filters.dateTo) where.receivedAt.lte = filters.dateTo
      }
      const receivings = await prisma.receiving.findMany({
        where,
        include: {
          merchant: { select: { name: true } },
          customer: { select: { name: true, code: true } },
          goodsType: { select: { name: true } },
          goodsCurrency: { select: { code: true } },
        },
        orderBy: { receivedAt: 'desc' },
        skip: pagination.skip,
        take: pagination.take,
      })
      const total = await prisma.receiving.count({ where })
      const data = receivings.map((r) => ({
        label: r.receivingNumber,
        date: r.receivedAt.toISOString().slice(0, 10),
        customer: `${r.customer.name} (${r.customer.code})`,
        merchant: r.merchant.name,
        category: r.goodsType.name,
        parcels: String(r.parcels),
        weight: r.weightKg != null ? money(r.weightKg.toString()).toFixed(2) : '—',
        status: r.status,
        goodsValue: money(r.goodsInvoiceValue.toString()).toFixed(2),
        currency: r.goodsCurrency.code,
      }))
      return { data, pagination: paginationMeta(pagination.page, pagination.pageSize, total) }
    }

    case 'lebanon-deliveries': {
      const where: Prisma.DeliveryWhereInput = {}
      if (filters.dateFrom || filters.dateTo) {
        const range: Prisma.DateTimeFilter = {}
        if (filters.dateFrom) range.gte = filters.dateFrom
        if (filters.dateTo) range.lte = filters.dateTo
        where.OR = [{ deliveredAt: range }, { createdAt: range }]
      }
      if (filters.driverId) where.driverId = filters.driverId
      const deliveries = await prisma.delivery.findMany({
        where,
        include: {
          customer: { select: { name: true, code: true } },
          driver: { select: { name: true } },
          currency: { select: { code: true } },
          shipment: { select: { shipmentNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: pagination.skip,
        take: pagination.take,
      })
      const total = await prisma.delivery.count({ where })
      const data = deliveries.map((d) => ({
        label: d.shipment.shipmentNumber,
        customer: `${d.customer.name} (${d.customer.code})`,
        driver: d.driver?.name ?? '—',
        amountDue: money(d.amountDue.toString()).toFixed(2),
        amountCollected: money(d.amountCollected.toString()).toFixed(2),
        currency: d.currency.code,
        status: d.deliveryStatus,
        paymentStatus: d.paymentStatus,
        deliveredAt: d.deliveredAt?.toISOString().slice(0, 10) ?? '—',
      }))
      return { data, pagination: paginationMeta(pagination.page, pagination.pageSize, total) }
    }

    case 'merchant-detail': {
      const merchants = await prisma.merchant.findMany({
        include: { account: { include: { currency: true } } },
      })
      const balances = await getAccountBalancesBatch(
        prisma,
        merchants.filter((m) => m.account).map((m) => m.account!.id),
      )

      const receivingWhere: Prisma.ReceivingWhereInput = {}
      if (filters.dateFrom || filters.dateTo) {
        receivingWhere.receivedAt = {}
        if (filters.dateFrom) receivingWhere.receivedAt.gte = filters.dateFrom
        if (filters.dateTo) receivingWhere.receivedAt.lte = filters.dateTo
      }

      const receivingGroups = await prisma.receiving.groupBy({
        by: ['merchantId'],
        where: receivingWhere,
        _count: { id: true },
        _sum: { parcels: true, goodsInvoiceValue: true },
      })
      const countByMerchant = new Map(receivingGroups.map((r) => [r.merchantId, r._count.id]))
      const parcelsByMerchant = new Map(receivingGroups.map((r) => [r.merchantId, r._sum.parcels ?? 0]))
      const goodsValueByMerchant = new Map(receivingGroups.map((r) => [r.merchantId, r._sum.goodsInvoiceValue?.toString() ?? '0']))

      const data = merchants.map((m) => ({
        label: m.name,
        merchant: m.name,
        currency: m.account?.currency.code ?? 'USD',
        receivings: String(countByMerchant.get(m.id) ?? 0),
        parcels: String(parcelsByMerchant.get(m.id) ?? 0),
        goodsValue: money(goodsValueByMerchant.get(m.id) ?? '0').toFixed(2),
        value: m.account ? (balances.get(m.account.id)?.balance ?? '0.00') : '0.00',
      }))
      data.sort((a, b) => parseFloat(b.value) - parseFloat(a.value))
      return { data, pagination: paginationMeta(1, data.length, data.length) }
    }

    default:
      throw new AppError('REPORT_NOT_FOUND', 'Report not found.', 404)
  }
}
