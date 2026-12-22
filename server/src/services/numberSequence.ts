import type { Prisma, PrismaClient } from '@prisma/client'
import { AppError } from '../utils/errors.js'

type Tx = Prisma.TransactionClient | PrismaClient

export async function nextNumber(
  tx: Tx,
  entityKey: string,
  fallbackPrefix: string,
  fallbackPadLength = 4,
): Promise<string> {
  return (await nextNumbers(tx, entityKey, fallbackPrefix, fallbackPadLength, 1))[0]
}

/** The next `count` numbers, in order, taken in one database round trip. */
export async function nextNumbers(
  tx: Tx,
  entityKey: string,
  fallbackPrefix: string,
  fallbackPadLength: number,
  count: number,
): Promise<string[]> {
  const seq = await tx.numberSequence.upsert({
    where: { entityKey },
    create: { entityKey, prefix: fallbackPrefix, padLength: fallbackPadLength, lastValue: count },
    update: { lastValue: { increment: count } },
  })
  const prefix = seq.prefix || fallbackPrefix
  const padLength = seq.padLength || fallbackPadLength
  return Array.from({ length: count }, (_, i) => `${prefix}${String(seq.lastValue - count + 1 + i).padStart(padLength, '0')}`)
}

const PREFIX_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$/

export function validateDocumentPrefix(prefix: string): string {
  const trimmed = prefix.trim()
  if (!PREFIX_PATTERN.test(trimmed)) {
    throw new AppError('INVALID_PREFIX', 'Prefix must be 1–12 characters: letters, numbers, hyphen, underscore.', 422)
  }
  return trimmed
}

export function previewDocumentNumber(prefix: string, padLength: number, nextValue: number): string {
  return `${prefix}${String(nextValue).padStart(padLength, '0')}`
}

/** Read-only next code preview (does not increment sequence). */
export async function peekNextNumber(
  tx: Tx,
  entityKey: string,
  fallbackPrefix: string,
  fallbackPadLength = 4,
): Promise<string> {
  const seq = await tx.numberSequence.findUnique({ where: { entityKey } })
  if (!seq) {
    return previewDocumentNumber(fallbackPrefix, fallbackPadLength, 1)
  }
  return previewDocumentNumber(seq.prefix, seq.padLength, seq.lastValue + 1)
}

export async function initNumberSequences(tx: Tx) {
  const defaults: Array<{ entityKey: string; prefix: string; padLength: number }> = [
    { entityKey: 'customer', prefix: 'C-', padLength: 3 },
    { entityKey: 'merchant', prefix: 'M-', padLength: 3 },
    { entityKey: 'receiving', prefix: 'RCV-', padLength: 4 },
    { entityKey: 'shipment', prefix: 'SHP-', padLength: 5 },
    { entityKey: 'air_load', prefix: 'AIR-', padLength: 4 },
    { entityKey: 'sea_load', prefix: 'SEA-', padLength: 4 },
    { entityKey: 'driver', prefix: 'DRV-', padLength: 3 },
    { entityKey: 'employee', prefix: 'EMP-', padLength: 3 },
    { entityKey: 'expense', prefix: 'EXP-', padLength: 4 },
    { entityKey: 'settlement', prefix: 'SET-', padLength: 4 },
    { entityKey: 'payment', prefix: 'PAY-', padLength: 4 },
    { entityKey: 'collection', prefix: 'COL-', padLength: 4 },
    { entityKey: 'transfer', prefix: 'TRF-', padLength: 4 },
    { entityKey: 'delivery', prefix: 'DEL-', padLength: 4 },
    { entityKey: 'ledger', prefix: 'LED-', padLength: 5 },
  ]
  for (const d of defaults) {
    await tx.numberSequence.upsert({
      where: { entityKey: d.entityKey },
      create: { ...d, lastValue: 0 },
      update: {},
    })
  }
}

/**
 * Like nextNumber, but never hands out a code that is already in use (for example a number an Admin chose by hand).
 * `isTaken` says whether a finished code like "C-200" already exists.
 */
export async function nextNumberAvoiding(
  tx: Tx,
  entityKey: string,
  fallbackPrefix: string,
  fallbackPadLength: number,
  isTaken: (code: string) => Promise<boolean>,
): Promise<string> {
  for (let attempt = 0; attempt < 5000; attempt += 1) {
    const code = await nextNumber(tx, entityKey, fallbackPrefix, fallbackPadLength)
    if (!(await isTaken(code))) return code
  }
  throw new AppError('NUMBER_EXHAUSTED', 'Could not find a free number. Check Settings > Numbering.', 409)
}

/** Read-only: the next code that will really be used, skipping codes already taken. */
export async function peekNextFreeNumber(
  tx: Tx,
  entityKey: string,
  fallbackPrefix: string,
  fallbackPadLength: number,
  isTaken: (code: string) => Promise<boolean>,
): Promise<string> {
  const seq = await tx.numberSequence.findUnique({ where: { entityKey } })
  const prefix = seq?.prefix || fallbackPrefix
  const pad = seq?.padLength || fallbackPadLength
  let value = (seq?.lastValue ?? 0) + 1
  for (let i = 0; i < 5000; i += 1, value += 1) {
    const code = previewDocumentNumber(prefix, pad, value)
    if (!(await isTaken(code))) return code
  }
  return previewDocumentNumber(prefix, pad, value)
}

/** The code for a hand-chosen number, in the same format as automatic codes (prefix + padded number). */
export async function formatChosenNumber(
  tx: Tx,
  entityKey: string,
  fallbackPrefix: string,
  fallbackPadLength: number,
  value: number,
): Promise<string> {
  const seq = await tx.numberSequence.findUnique({ where: { entityKey } })
  return previewDocumentNumber(seq?.prefix || fallbackPrefix, seq?.padLength || fallbackPadLength, value)
}
