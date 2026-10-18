/**
 * Phase 7: the prepared staging files are consistent with each other and with the server's own boot guards.
 * (Docker is not needed: the files are read as text.) Nothing here starts or deploys anything.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateEnvironment } from '../config/env.js'

const root = resolve(process.cwd(), process.cwd().endsWith('server') ? '..' : '.')
const read = (p: string) => readFileSync(resolve(root, p), 'utf8')

const compose = read('docker-compose.staging.yml')
const caddy = read('deploy/Caddyfile')
const envExample = read('deploy/staging.env.example')
const apiDockerfile = read('deploy/Dockerfile.api')

/** The settings the compose file gives the API, with the ${...} values filled in the way the environment file would. */
function composeApiEnvironment(): Record<string, string> {
  const vars: Record<string, string> = {
    POSTGRES_USER: 'ship_erp',
    POSTGRES_PASSWORD: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6',
    POSTGRES_DB: 'ship_erp_staging',
    JWT_SECRET: 'Zk3-vQ9mT7xLp2RwYc8NfHb5Ud6GsAe1JoXiKt4Vn0MqPrWyBzCjDlEhFgUaSO9',
    STAGING_HOST: 'staging.example.com',
    STAGING_GATE_PASSWORD_HASH: '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$ZmFrZWhhc2hmb3J0ZXN0aW5nb25seQ',
  }
  const apiBlock = compose.slice(compose.indexOf('\n  api:'), compose.indexOf('\n  web:'))
  const envBlock = apiBlock.slice(apiBlock.indexOf('environment:'), apiBlock.indexOf('expose:'))
  const out: Record<string, string> = {}
  for (const line of envBlock.split('\n').slice(1)) {
    const m = /^\s{6}([A-Z_]+):\s*(.+)$/.exec(line)
    if (!m) continue
    let value = m[2].trim().replace(/^'(.*)'$/, '$1')
    value = value.replace(/\$\{([A-Z_]+)(?::[-?][^}]*)?\}/g, (_all, name: string) => vars[name] ?? (name === 'TRUST_PROXY' ? '172.16.0.0/12' : name === 'LOG_LEVEL' ? 'info' : ''))
    out[m[1]] = value
  }
  return out
}

describe('staging files', () => {
  it('the settings in the compose file are accepted by the server boot guards as a staging system', () => {
    const e = composeApiEnvironment()
    expect(e.APP_ENV).toBe('staging')
    const checked = validateEnvironment(e)
    expect(checked.isStaging).toBe(true)
    expect(checked.cookieSecure).toBe(true)
    expect(checked.CORS_ORIGIN).toBe('https://staging.example.com')
    expect(new URL(e.DATABASE_URL).hostname).toBe('db')
  })

  it('the database has no published port and only 80 and 443 are open', () => {
    const dbBlock = compose.slice(compose.indexOf('\n  db:'), compose.indexOf('\n  api:'))
    const apiBlock = compose.slice(compose.indexOf('\n  api:'), compose.indexOf('\n  web:'))
    expect(dbBlock).not.toMatch(/\n\s+ports:/)
    expect(apiBlock).not.toMatch(/\n\s+ports:/)
    const published = [...compose.matchAll(/-\s*'(\d+):(\d+)'/g)].map((m) => m[1])
    expect(published.sort()).toEqual(['443', '80'])
  })

  it('no secret is written into the compose file, the Dockerfiles or the proxy file', () => {
    for (const text of [compose, caddy, apiDockerfile, read('deploy/Dockerfile.web')]) {
      expect(text).not.toMatch(/ship_erp_ci|password\s*[:=]\s*['"]?[A-Za-z0-9!@#$%^&*]{8,}/i)
    }
    // Required values must be demanded, not defaulted.
    expect(compose).toMatch(/POSTGRES_PASSWORD:\s*\$\{POSTGRES_PASSWORD:\?/)
    expect(compose).toMatch(/JWT_SECRET:\s*\$\{JWT_SECRET:\?/)
    expect(compose).toMatch(/GATE_PASSWORD_HASH:\s*\$\{GATE_PASSWORD_HASH:\?/)
  })

  it('the environment template holds placeholders only', () => {
    expect(envExample).toMatch(/POSTGRES_PASSWORD=GENERATE_/)
    expect(envExample).toMatch(/JWT_SECRET=GENERATE_/)
    expect(envExample).toMatch(/GATE_PASSWORD_HASH=PASTE_/)
    expect(envExample).not.toMatch(/\$2[aby]\$/) // no real bcrypt hash
  })

  it('the proxy forces HTTPS headers, keeps search engines away, gates everything except /ready', () => {
    expect(caddy).toContain('Strict-Transport-Security')
    expect(caddy).toContain('X-Robots-Tag "noindex, nofollow"')
    expect(caddy).toContain('Disallow: /')
    const gate = caddy.indexOf('basic_auth')
    expect(gate).toBeGreaterThan(caddy.indexOf('handle /ready'))
    expect(gate).toBeLessThan(caddy.indexOf('handle /api/*'))
    expect(gate).toBeLessThan(caddy.indexOf('file_server'))
  })

  it('the API image runs as a normal user, has a health check, and the web build uses the same-origin API path', () => {
    expect(apiDockerfile).toMatch(/\nUSER node/)
    expect(apiDockerfile).toMatch(/HEALTHCHECK[\s\S]+\/ready/)
    expect(read('deploy/Dockerfile.web')).toContain('VITE_API_BASE_URL=/api')
  })
})
