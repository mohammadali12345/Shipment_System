import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { ensureEmployeeAccount, getAccountBalance } from '../finance/ledger.js'
import { buildLedgerWithRunningBalance } from '../finance/accountLedger.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'

function buildEmployeeWhere(input: {
  search?: string
  status?: string
  outstanding?: boolean
}): Prisma.EmployeeWhereInput {
  const where: Prisma.EmployeeWhereInput = {}
  if (input.status) where.status = input.status as Prisma.EnumEmployeeStatusFilter['equals']
  if (input.search) {
    where.OR = [
      { name: { contains: input.search, mode: 'insensitive' } },
      { code: { contains: input.search, mode: 'insensitive' } },
      { phone: { contains: input.search, mode: 'insensitive' } },
      { roleTitle: { contains: input.search, mode: 'insensitive' } },
    ]
  }
  return where
}

export async function listEmployees(
  prisma: PrismaClient,
  input: PaginationParams & { search?: string; status?: string; outstanding?: boolean },
) {
  const where = buildEmployeeWhere(input)

  const [total, data] = await Promise.all([
    prisma.employee.count({ where }),
    prisma.employee.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { name: 'asc' },
      include: { account: { include: { currency: true } } },
    }),
  ])

  const enriched = await Promise.all(
    data.map(async (employee) => {
      let outstanding = '0.00'
      let accountId: string | null = employee.account?.id ?? null
      if (employee.account) {
        const balance = await getAccountBalance(prisma, employee.account.id)
        outstanding = balance.balance.toFixed(2)
        accountId = employee.account.id
      }
      return {
        ...employee,
        accountId,
        outstanding,
        currency: employee.account?.currency ?? null,
      }
    }),
  )

  const filtered = input.outstanding === true
    ? enriched.filter((e) => money(e.outstanding).gt(0))
    : input.outstanding === false
      ? enriched.filter((e) => money(e.outstanding).lte(0))
      : enriched

  const active = await prisma.employee.count({ where: { ...where, status: 'ACTIVE' } })
  const withOutstanding = filtered.filter((e) => money(e.outstanding).gt(0)).length

  const outstandingByCurrency = new Map<string, ReturnType<typeof money>>()
  for (const row of filtered) {
    if (money(row.outstanding).lte(0) || !row.currency) continue
    const code = row.currency.code
    outstandingByCurrency.set(code, (outstandingByCurrency.get(code) ?? money(0)).plus(row.outstanding))
  }

  return {
    data: input.outstanding != null ? filtered : enriched,
    pagination: paginationMeta(input.page, input.pageSize, input.outstanding != null ? filtered.length : total),
    summary: {
      totalEmployees: total,
      activeEmployees: active,
      withOutstanding,
      outstandingByCurrency: [...outstandingByCurrency.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, amount]) => ({ code, amount: amount.toFixed(2) })),
    },
  }
}

export async function getEmployeeDetail(prisma: PrismaClient, id: string) {
  const employee = await prisma.employee.findUnique({
    where: { id },
    include: { account: { include: { currency: true } } },
  })
  if (!employee) throw new AppError('EMPLOYEE_NOT_FOUND', 'Employee not found.', 404)

  let balance = { debit: '0.00', credit: '0.00', balance: '0.00' }
  let ledgerEntries: Awaited<ReturnType<typeof buildLedgerWithRunningBalance>> = []
  if (employee.account) {
    const bal = await getAccountBalance(prisma, employee.account.id)
    balance = {
      debit: bal.debit.toFixed(2),
      credit: bal.credit.toFixed(2),
      balance: bal.balance.toFixed(2),
    }
    ledgerEntries = await buildLedgerWithRunningBalance(prisma, employee.account.id)
    ledgerEntries = ledgerEntries.filter((e) => e.type === 'ADVANCE' || e.type === 'REPAYMENT')
  }

  return {
    employee,
    accountId: employee.account?.id ?? null,
    balance,
    advanceHistory: ledgerEntries,
  }
}

export async function createEmployee(
  prisma: PrismaClient,
  input: {
    name: string
    phone: string
    roleTitle: string
    department?: string
    notes?: string
    hireDate?: Date
    userId: string
  },
) {
  return prisma.$transaction(async (tx) => {
    const usd = await tx.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const code = await nextNumber(tx, 'employee', 'EMP-', 3)
    const employee = await tx.employee.create({
      data: {
        code,
        name: input.name,
        phone: input.phone,
        roleTitle: input.roleTitle,
        department: input.department,
        hireDate: input.hireDate ?? new Date(),
        status: 'ACTIVE',
      },
    })

    await ensureEmployeeAccount(tx, employee.id, usd.id)

    await writeAudit(prisma, {
      userId: input.userId,
      action: 'CREATE',
      entityType: 'Employee',
      entityId: employee.id,
      afterJson: employee,
    })

    return employee
  })
}

export async function updateEmployee(
  prisma: PrismaClient,
  id: string,
  input: {
    name?: string
    phone?: string
    roleTitle?: string
    department?: string
    status?: 'ACTIVE' | 'INACTIVE'
    userId: string
  },
) {
  const existing = await prisma.employee.findUnique({ where: { id } })
  if (!existing) throw new AppError('EMPLOYEE_NOT_FOUND', 'Employee not found.', 404)

  const employee = await prisma.employee.update({
    where: { id },
    data: {
      name: input.name,
      phone: input.phone,
      roleTitle: input.roleTitle,
      department: input.department,
      status: input.status,
    },
  })

  await writeAudit(prisma, {
    userId: input.userId,
    action: 'UPDATE',
    entityType: 'Employee',
    entityId: id,
    beforeJson: existing,
    afterJson: employee,
  })

  return employee
}

/** An employee can be permanently deleted only when nothing in the system points to them. */
export async function getEmployeeDeleteEligibility(prisma: PrismaClient, id: string) {
  const employee = await prisma.employee.findUnique({ where: { id }, include: { account: true } })
  if (!employee) throw new AppError('EMPLOYEE_NOT_FOUND', 'Employee not found.', 404)

  const [expenses, ledgerCount] = await Promise.all([
    prisma.expense.count({ where: { employeeId: id } }),
    employee.account ? prisma.ledgerEntry.count({ where: { accountId: employee.account.id } }) : Promise.resolve(0),
  ])
  const blockers: string[] = []
  if (ledgerCount) blockers.push(`${ledgerCount} advance or payment record${ledgerCount === 1 ? '' : 's'}`)
  if (expenses) blockers.push(`${expenses} expense${expenses === 1 ? '' : 's'}`)
  return { canHardDelete: blockers.length === 0, blockers, suggestArchive: blockers.length > 0 }
}

export async function deleteEmployeeSafe(prisma: PrismaClient, id: string, userId: string) {
  const eligibility = await getEmployeeDeleteEligibility(prisma, id)
  if (!eligibility.canHardDelete) {
    throw new AppError(
      'EMPLOYEE_DELETE_BLOCKED',
      `Cannot delete this employee because they have ${eligibility.blockers.join(', ')}. Archive the employee instead.`,
      409,
      { blockers: eligibility.blockers },
    )
  }
  const employee = await prisma.employee.findUnique({ where: { id }, include: { account: true } })
  if (!employee) throw new AppError('EMPLOYEE_NOT_FOUND', 'Employee not found.', 404)
  await prisma.$transaction(async (tx) => {
    if (employee.account) await tx.account.delete({ where: { id: employee.account.id } })
    await tx.employee.delete({ where: { id } })
  })
  await writeAudit(prisma, {
    userId,
    action: 'DELETE',
    entityType: 'Employee',
    entityId: id,
    beforeJson: employee,
  })
}
