/** Staff side of the customer page: the customer's login, and the payments customers tell us about. */
import type { PrismaClient } from '@prisma/client'
import argon2 from 'argon2'
import { generateTemporaryPassword } from '../../auth/passwordPolicy.js'
import { revokeUserSessions } from '../../auth/sessions.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { recordPayment } from '../finance/financeService.js'

const loginOf = (db: PrismaClient, customerId: string) =>
  db.user.findUnique({ where: { customerId }, select: { id: true, active: true, lastLoginAt: true, mustChangePassword: true, lockedUntil: true, createdAt: true } })

export async function portalAccount(db: PrismaClient, customerId: string) {
  const c = await db.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { code: true } })
  if (!c) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)
  const u = await loginOf(db, customerId)
  return { loginName: c.code, account: u ? { active: u.active, lastLoginAt: u.lastLoginAt, mustChangePassword: u.mustChangePassword, locked: Boolean(u.lockedUntil && u.lockedUntil > new Date()), createdAt: u.createdAt } : null }
}

/** Creates the login, or gives a new temporary password to an existing one (and turns it on). */
export async function issuePortalPassword(db: PrismaClient, actorId: string, customerId: string) {
  const c = await db.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true, code: true, name: true, phone: true, email: true } })
  if (!c) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)
  const temporaryPassword = generateTemporaryPassword()
  const passwordHash = await argon2.hash(temporaryPassword)
  const existing = await loginOf(db, c.id)
  const reset = { passwordHash, mustChangePassword: true, active: true, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date() }
  if (existing) {
    await db.user.update({ where: { id: existing.id }, data: reset })
    await revokeUserSessions(db, existing.id, 'password_reset_by_admin')
    await writeAudit(db, { userId: actorId, action: 'PASSWORD_RESET', entityType: 'User', entityId: existing.id, afterJson: { customer: c.code, portal: true } })
  } else {
    // The email is only an inner key: customers sign in with their customer code.
    const email = `${c.code.toLowerCase().replace(/[^a-z0-9-]/g, '')}.${c.id.slice(0, 8)}@customers.skycargo.invalid`
    const user = await db.user.create({ data: { name: c.name, email, phone: c.phone, role: 'CUSTOMER', customerId: c.id, ...reset } })
    await writeAudit(db, { userId: actorId, action: 'CREATE', entityType: 'User', entityId: user.id, afterJson: { role: 'CUSTOMER', customer: c.code } })
  }
  return { loginName: c.code, temporaryPassword }
}

export async function setPortalActive(db: PrismaClient, actorId: string, customerId: string, active: boolean) {
  const u = await loginOf(db, customerId)
  if (!u) throw new AppError('NO_LOGIN', 'This customer has no login yet.', 404)
  await db.user.update({ where: { id: u.id }, data: { active } })
  if (!active) await revokeUserSessions(db, u.id, 'account_disabled')
  await writeAudit(db, { userId: actorId, action: 'STATUS_CHANGE', entityType: 'User', entityId: u.id, afterJson: { active, portal: true } })
  return { ok: true }
}

const noticeSelect = {
  id: true, amount: true, method: true, reference: true, note: true, paidOn: true, status: true, reviewNote: true, reviewedAt: true, createdAt: true, ledgerEntryId: true,
  currency: { select: { code: true } }, customer: { select: { id: true, name: true, code: true } }, reviewedBy: { select: { name: true } },
} as const

export async function listPaymentNotices(db: PrismaClient, filter: { status?: 'PENDING' | 'CONFIRMED' | 'REJECTED'; customerId?: string }) {
  const [rows, pending] = await Promise.all([
    db.paymentNotice.findMany({ where: { status: filter.status, customerId: filter.customerId }, orderBy: { createdAt: filter.status === 'PENDING' ? 'asc' : 'desc' }, take: 200, select: noticeSelect }),
    db.paymentNotice.count({ where: { status: 'PENDING', customerId: filter.customerId } }),
  ])
  return { data: rows.map(({ amount, currency, reviewedBy, ...r }) => ({ ...r, amount: money(amount.toString()).toFixed(2), currency: currency.code, reviewedBy: reviewedBy?.name ?? null })), pending }
}

/** Finance saw the money: records the real payment (same rules as Record Payment) and links it to the notice. */
export async function confirmPaymentNotice(db: PrismaClient, input: { id: string; actorId: string; canApprove: boolean; appliesTo: 'SHIPPING' | 'GOODS'; amount?: string; cashboxAccountId?: string; note?: string }) {
  const n = await db.paymentNotice.findUnique({ where: { id: input.id }, include: { customer: { select: { code: true, account: { select: { id: true, currencyId: true } } } } } })
  if (!n) throw new AppError('NOT_FOUND', 'Payment notice not found.', 404)
  if (n.status !== 'PENDING') throw new AppError('NOTICE_CLOSED', `This notice is already ${n.status.toLowerCase()}.`, 409)
  const account = n.customer.account
  if (!account || account.currencyId !== n.currencyId) throw new AppError('NO_ACCOUNT', 'The customer has no account in this currency.', 422)
  const entry = await recordPayment(db, {
    accountId: account.id,
    amount: input.amount ?? money(n.amount.toString()).toFixed(2),
    paymentMethod: n.method.slice(0, 40),
    reference: n.reference?.slice(0, 100) ?? undefined,
    notes: [`Payment notice from the customer page (${n.customer.code})`, input.note].filter(Boolean).join('. ').slice(0, 500),
    occurredAt: n.paidOn,
    createdById: input.actorId,
    clientMutationId: `payment-notice-${n.id}`,
    cashboxAccountId: input.cashboxAccountId,
    appliesTo: input.appliesTo,
    allowCredit: true,
    canApprove: input.canApprove,
  })
  const done = await db.paymentNotice.updateMany({ where: { id: n.id, status: 'PENDING' }, data: { status: 'CONFIRMED', ledgerEntryId: entry.id, reviewedById: input.actorId, reviewedAt: new Date(), reviewNote: input.note } })
  if (done.count) await writeAudit(db, { userId: input.actorId, action: 'UPDATE', entityType: 'PaymentNotice', entityId: n.id, afterJson: { status: 'CONFIRMED', ledgerEntryId: entry.id } })
  return { ok: true, ledgerEntryId: entry.id }
}

export async function rejectPaymentNotice(db: PrismaClient, input: { id: string; actorId: string; reason: string }) {
  const done = await db.paymentNotice.updateMany({ where: { id: input.id, status: 'PENDING' }, data: { status: 'REJECTED', reviewedById: input.actorId, reviewedAt: new Date(), reviewNote: input.reason } })
  if (!done.count) throw new AppError('NOTICE_CLOSED', 'This notice was already checked.', 409)
  await writeAudit(db, { userId: input.actorId, action: 'UPDATE', entityType: 'PaymentNotice', entityId: input.id, afterJson: { status: 'REJECTED', reason: input.reason } })
  return { ok: true }
}
