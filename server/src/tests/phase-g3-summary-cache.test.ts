import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cachedSummary, clearSummaryCache, currencyCodeMap } from '../utils/responseCache.js'

describe('summary cache', () => {
  beforeEach(() => clearSummaryCache())

  it('is off when the time is 0', async () => {
    let n = 0
    await cachedSummary('k', 0, async () => ++n)
    await cachedSummary('k', 0, async () => ++n)
    expect(n).toBe(2)
  })

  it('serves a repeat from the cache, and two simultaneous requests share one calculation', async () => {
    let n = 0
    const slow = async () => {
      n++
      await new Promise((r) => setTimeout(r, 20))
      return n
    }
    const [a, b] = await Promise.all([cachedSummary('k', 10, slow), cachedSummary('k', 10, slow)])
    expect(a).toBe(1)
    expect(b).toBe(1)
    expect(await cachedSummary('k', 10, slow)).toBe(1)
    expect(n).toBe(1)
  })

  it('different keys (different people or rights) never share an answer', async () => {
    expect(await cachedSummary('OWNER:a', 10, async () => 'owner view')).toBe('owner view')
    expect(await cachedSummary('TURKEY:b', 10, async () => 'turkey view')).toBe('turkey view')
    expect(await cachedSummary('OWNER:a', 10, async () => 'recalculated')).toBe('owner view')
  })

  it('expires after the time limit', async () => {
    vi.useFakeTimers()
    try {
      let n = 0
      await cachedSummary('k', 5, async () => ++n)
      vi.advanceTimersByTime(4_000)
      await cachedSummary('k', 5, async () => ++n)
      expect(n).toBe(1)
      vi.advanceTimersByTime(2_000)
      await cachedSummary('k', 5, async () => ++n)
      expect(n).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('clearing (what every saved change does) forces a fresh calculation, and an answer being worked out is not kept', async () => {
    let n = 0
    await cachedSummary('k', 10, async () => ++n)
    clearSummaryCache()
    await cachedSummary('k', 10, async () => ++n)
    expect(n).toBe(2)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const stale = cachedSummary('j', 10, async () => {
      await gate
      return 'old'
    })
    clearSummaryCache() // a change was saved while it was being worked out
    release()
    expect(await stale).toBe('old')
    expect(await cachedSummary('j', 10, async () => 'new')).toBe('new')
  })

  it('a failed calculation is not cached', async () => {
    await expect(cachedSummary('k', 10, async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(await cachedSummary('k', 10, async () => 'fine')).toBe('fine')
  })

  it('reads the currency list once, not once per screen section', async () => {
    let reads = 0
    const prisma = { currency: { findMany: async () => (reads++, [{ id: '1', code: 'USD' }]) } }
    expect((await currencyCodeMap(prisma as never)).get('1')).toBe('USD')
    await currencyCodeMap(prisma as never)
    expect(reads).toBeLessThanOrEqual(1)
  })
})
