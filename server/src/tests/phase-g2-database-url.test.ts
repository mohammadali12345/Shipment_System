import { describe, expect, it } from 'vitest'
import { tunedDatabaseUrl } from '../config/databaseUrl.js'

describe('tunedDatabaseUrl', () => {
  const pooler = 'postgresql://postgres.abc:pw@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require'

  it('limits the connections and lengthens the waits on staging and production', () => {
    for (const env of ['staging', 'production']) {
      const u = new URL(tunedDatabaseUrl(pooler, env))
      expect(u.searchParams.get('connection_limit')).toBe('6')
      // The statement time limit is off by default (a pooler may refuse start-up options).
      expect(u.searchParams.has('options')).toBe(false)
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

  it('adds the statement time limit to existing start-up options, keeps an explicit one, and can leave it out', () => {
    const withOptions = 'postgresql://u:pw@h:5432/d?options=' + encodeURIComponent('-c search_path=public')
    expect(new URL(tunedDatabaseUrl(withOptions, 'production', { statementTimeoutMs: 30000 })).searchParams.get('options')).toBe('-c search_path=public -c statement_timeout=30000')
    const own = 'postgresql://u:pw@h:5432/d?options=' + encodeURIComponent('-c statement_timeout=5000')
    expect(new URL(tunedDatabaseUrl(own, 'production', { statementTimeoutMs: 30000 })).searchParams.get('options')).toBe('-c statement_timeout=5000')
    expect(new URL(tunedDatabaseUrl('postgresql://u:pw@h:5432/d', 'staging', { statementTimeoutMs: 12000 })).searchParams.get('options')).toBe('-c statement_timeout=12000')
    expect(new URL(tunedDatabaseUrl('postgresql://u:pw@h:5432/d', 'staging', { statementTimeoutMs: 0 })).searchParams.has('options')).toBe(false)
  })

  it('returns an unreadable address unchanged', () => {
    expect(tunedDatabaseUrl('not a url', 'staging')).toBe('not a url')
  })
})
