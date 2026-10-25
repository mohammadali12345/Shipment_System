import { describe, expect, it } from 'vitest'
import { tunedDatabaseUrl } from '../config/databaseUrl.js'

describe('tunedDatabaseUrl', () => {
  const pooler = 'postgresql://postgres.abc:pw@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require'

  it('limits the connections and lengthens the waits on staging and production', () => {
    for (const env of ['staging', 'production']) {
      const u = new URL(tunedDatabaseUrl(pooler, env))
      expect(u.searchParams.get('connection_limit')).toBe('10')
      expect(u.searchParams.get('pool_timeout')).toBe('60')
      expect(u.searchParams.get('connect_timeout')).toBe('30')
      expect(u.searchParams.get('sslmode')).toBe('require')
      expect(u.password).toBe('pw')
    }
  })

  it('leaves development and the tests alone', () => {
    expect(tunedDatabaseUrl(pooler, 'development')).toBe(pooler)
    expect(tunedDatabaseUrl(pooler, 'test')).toBe(pooler)
  })

  it('never overrides what the address already says, and honours an explicit limit', () => {
    const own = 'postgresql://u:pw@h:5432/d?connection_limit=3&pool_timeout=5'
    const u = new URL(tunedDatabaseUrl(own, 'staging', { connectionLimit: 9 }))
    expect(u.searchParams.get('connection_limit')).toBe('3')
    expect(u.searchParams.get('pool_timeout')).toBe('5')
    expect(new URL(tunedDatabaseUrl('postgresql://u:pw@h:5432/d', 'staging', { connectionLimit: 9 })).searchParams.get('connection_limit')).toBe('9')
  })

  it('returns an unreadable address unchanged', () => {
    expect(tunedDatabaseUrl('not a url', 'staging')).toBe('not a url')
  })
})
