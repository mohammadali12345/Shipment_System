#!/usr/bin/env node
/**
 * A private one-time web form on THIS computer (127.0.0.1 only) for typing the Supabase SESSION POOLER connection string
 * into your browser instead of a terminal. The string is checked and saved in the git-ignored file .env.staging; it is
 * never shown again and never sent anywhere. The form closes itself after saving (or after 15 minutes).
 *   node scripts/staging/secret-form.mjs
 */
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

const FILE = '.env.staging'
if (!existsSync(FILE)) {
  console.error('.env.staging does not exist. Run: node scripts/staging/setup-database.mjs --init')
  process.exit(1)
}
const token = randomBytes(24).toString('hex')

function validate(raw) {
  let url
  try {
    url = new URL(raw.trim())
  } catch {
    return { error: 'That is not a valid connection string. If the database password contains symbols such as @ # / ? , reset the Supabase database password to letters and digits only and copy the string again.' }
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) return { error: 'The string must start with postgresql:// or postgres://' }
  if (/YOUR-PASSWORD|\[.*\]/.test(raw)) return { error: 'The string still contains the placeholder [YOUR-PASSWORD]: replace it (brackets included) with your real database password.' }
  if (!url.password) return { error: 'The string has no password in it.' }
  if (/^(localhost|127\.|0\.0\.0\.0)/.test(url.hostname)) return { error: 'That is a database on this computer. Staging must use the hosted Supabase database.' }
  if (!/supabase\.(com|co)$/.test(url.hostname)) return { error: 'That host is not a Supabase address.' }
  if (url.port === '6543') return { error: 'That is the transaction pooler (port 6543). Use the SESSION pooler (port 5432).' }
  if (url.port && url.port !== '5432') return { error: `Unexpected port ${url.port}: the session pooler uses 5432.` }
  url.searchParams.set('sslmode', 'require')
  return { url }
}

const page = (message = '', ok = false) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Staging database connection</title>
<body style="font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#0f172a">
<h1 style="font-size:20px">Staging database connection (private)</h1>
<p>Everything typed here is saved only in a private file on this computer and is never shown again or sent anywhere except to Render's own API to check the key.</p>
${message ? `<p role="${ok ? 'status' : 'alert'}" style="padding:10px;border-radius:6px;background:${ok ? '#dcfce7' : '#fee2e2'}">${message}</p>` : ''}
${ok ? '' : `<form method="post" action="/${token}" autocomplete="off">
<p><b>1. Supabase Session pooler connection string</b> (port 5432), with your real database password in place of <code>[YOUR-PASSWORD]</code> (leave empty to keep the one already saved):</p>
<input name="url" type="password" autocomplete="off" style="width:100%;padding:10px;font-size:14px;box-sizing:border-box" placeholder="postgresql://postgres.xxxx:••••@aws-0-…pooler.supabase.com:5432/postgres" autofocus>
<p><b>2. Render API key</b> (Render: Account Settings, API Keys, Create API Key; starts with rnd_). Lets Claude update the Render settings for you. Leave empty to keep the one already saved:</p>
<input name="render" type="password" autocomplete="off" style="width:100%;padding:10px;font-size:14px;box-sizing:border-box" placeholder="rnd_...">
<p><button style="padding:10px 18px;font-size:15px">Save privately</button></p></form>`}
</body></html>`

const server = createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' })
    res.end(body)
  }
  if (req.url !== `/${token}`) return send(404, 'Not found')
  if (req.method === 'GET') return send(200, page())
  if (req.method !== 'POST') return send(405, 'Method not allowed')
  let data = ''
  req.on('data', (c) => {
    data += c
    if (data.length > 5000) req.destroy()
  })
  req.on('end', async () => {
    const form = new URLSearchParams(data)
    const rawUrl = (form.get('url') ?? '').trim()
    const rawRender = (form.get('render') ?? '').trim()
    if (!rawUrl && !rawRender) return send(400, page('Fill in at least one of the two boxes.'))
    const values = {}
    let host = ''
    if (rawUrl) {
      const check = validate(rawUrl)
      if (check.error) return send(400, page(check.error))
      values.DATABASE_URL = check.url.toString()
      values.STAGING_DATABASE_HOST = check.url.hostname.toLowerCase()
      host = check.url.hostname
    }
    if (rawRender) {
      if (!/^rnd_[A-Za-z0-9]{10,}$/.test(rawRender)) return send(400, page('That does not look like a Render API key (it starts with rnd_).'))
      const r = await fetch('https://api.render.com/v1/owners?limit=5', { headers: { Authorization: `Bearer ${rawRender}`, Accept: 'application/json' } }).catch(() => null)
      if (!r || !r.ok) return send(400, page('Render did not accept that key. Create a new one and try again.'))
      values.RENDER_API_KEY = rawRender
    }
    let text = readFileSync(FILE, 'utf8')
    for (const [k, v] of Object.entries(values)) {
      const line = `${k}='${v.replace(/'/g, '')}'`
      const pattern = new RegExp(`^${k}=.*$`, 'm')
      text = pattern.test(text) ? text.replace(pattern, () => line) : text.replace(/\n?$/, '\n') + line + '\n'
    }
    writeFileSync(FILE, text)
    send(200, page(`Saved${host ? ` (database host ${host})` : ''}${values.RENDER_API_KEY ? ', Render key accepted' : ''}. You can close this window and go back to Claude.`, true))
    console.log(`SAVED: ${Object.keys(values).join(', ')}${host ? ` (${host})` : ''}.`)
    setTimeout(() => process.exit(0), 500)
  })
})
server.listen(0, '127.0.0.1', () => {
  const address = `http://127.0.0.1:${server.address().port}/${token}`
  console.log('Private form is open in your browser (this computer only).')
  if (process.env.NO_OPEN === '1') console.log(`Open: ${address}`)
  else if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', address], { detached: true, stdio: 'ignore' }).unref()
  else console.log(`Open: ${address}`)
})
setTimeout(() => {
  console.log('TIMEOUT: the form closed without saving.')
  process.exit(2)
}, 15 * 60_000)
