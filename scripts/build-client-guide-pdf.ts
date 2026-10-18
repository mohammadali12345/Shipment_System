/**
 * Markdown → styled HTML → PDF via system Chrome/Edge (no extra npm packages).
 * Usage: npx tsx scripts/build-client-guide-pdf.ts
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const mdPath = path.join(root, 'docs', 'CLIENT_SYSTEM_GUIDE.md')
const pdfPath = path.join(root, 'docs', 'CLIENT_SYSTEM_GUIDE.pdf')
const htmlPath = path.join(root, 'docs', 'CLIENT_SYSTEM_GUIDE.html')

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function inlineFormat(text: string): string {
  let t = escapeHtml(text)
  t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>')
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
  return t
}

function mdToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let i = 0
  let inCode = false
  let inUl = false
  let inOl = false
  let tableRows: string[][] = []
  let inTable = false

  const closeLists = () => {
    if (inUl) {
      out.push('</ul>')
      inUl = false
    }
    if (inOl) {
      out.push('</ol>')
      inOl = false
    }
  }

  const flushTable = () => {
    if (!inTable || tableRows.length === 0) return
    const [header, ...body] = tableRows
    const bodyRows = body.filter((r) => !r.every((c) => /^:?-+:?$/.test(c.trim())))
    out.push('<table><thead><tr>')
    for (const c of header) out.push(`<th>${inlineFormat(c.trim())}</th>`)
    out.push('</tr></thead><tbody>')
    for (const row of bodyRows) {
      out.push('<tr>')
      for (const c of row) out.push(`<td>${inlineFormat(c.trim())}</td>`)
      out.push('</tr>')
    }
    out.push('</tbody></table>')
    tableRows = []
    inTable = false
  }

  while (i < lines.length) {
    const line = lines[i]

    if (line.startsWith('```')) {
      closeLists()
      flushTable()
      if (!inCode) {
        inCode = true
        out.push('<pre class="flow"><code>')
      } else {
        inCode = false
        out.push('</code></pre>')
      }
      i++
      continue
    }

    if (inCode) {
      out.push(`${escapeHtml(line)}\n`)
      i++
      continue
    }

    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      closeLists()
      const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim())
      if (!inTable) inTable = true
      tableRows.push(cells)
      i++
      continue
    } else if (inTable) {
      flushTable()
    }

    if (line.trim() === '---') {
      closeLists()
      out.push('<hr />')
      i++
      continue
    }

    if (line.startsWith('# ')) {
      closeLists()
      out.push(`<h1 class="doc-h1">${inlineFormat(line.slice(2))}</h1>`)
      i++
      continue
    }
    if (line.startsWith('## ')) {
      closeLists()
      const title = line.slice(3)
      const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      out.push(`<h2 id="${id}">${inlineFormat(title)}</h2>`)
      i++
      continue
    }
    if (line.startsWith('### ')) {
      closeLists()
      out.push(`<h3>${inlineFormat(line.slice(4))}</h3>`)
      i++
      continue
    }

    const ul = line.match(/^[-*] (.+)$/)
    if (ul) {
      if (inOl) {
        out.push('</ol>')
        inOl = false
      }
      if (!inUl) {
        out.push('<ul>')
        inUl = true
      }
      out.push(`<li>${inlineFormat(ul[1])}</li>`)
      i++
      continue
    }

    const ol = line.match(/^\d+\. (.+)$/)
    if (ol) {
      if (inUl) {
        out.push('</ul>')
        inUl = false
      }
      if (!inOl) {
        out.push('<ol>')
        inOl = true
      }
      out.push(`<li>${inlineFormat(ol[1])}</li>`)
      i++
      continue
    }

    if (line.trim() === '') {
      closeLists()
      i++
      continue
    }

    if (line.startsWith('*') && line.endsWith('*') && !line.startsWith('**')) {
      closeLists()
      out.push(`<p class="muted">${inlineFormat(line.replace(/^\\*|\\*$/g, ''))}</p>`)
      i++
      continue
    }

    closeLists()
    out.push(`<p>${inlineFormat(line)}</p>`)
    i++
  }

  closeLists()
  flushTable()
  return out.join('\n')
}

const CSS = `
  @page { size: A4; margin: 16mm 14mm 18mm; }
  :root {
    --navy: #0d1628; --navy-mid: #1a2744; --accent: #3b5bdb;
    --muted: #64748b; --border: #e2e8f0; --surface: #f8fafc; --text: #0f172a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: "Segoe UI", Calibri, "Helvetica Neue", Arial, sans-serif;
    font-size: 10.5pt; line-height: 1.45; color: var(--text); background: #fff;
  }
  .cover {
    page-break-after: always; min-height: 250mm; display: flex; flex-direction: column;
    justify-content: space-between; padding: 32mm 12mm 24mm;
    background:
      radial-gradient(ellipse 80% 50% at 10% 0%, rgba(56,189,248,0.18), transparent 55%),
      linear-gradient(165deg, var(--navy) 0%, var(--navy-mid) 55%, #152038 100%);
    color: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .cover-brand { display: flex; align-items: center; gap: 14px; }
  .cover-mark {
    width: 52px; height: 52px; border-radius: 14px;
    background: linear-gradient(145deg, #38bdf8, #0284c7);
    display: flex; align-items: center; justify-content: center;
    font-size: 22px; font-weight: 800; color: var(--navy);
  }
  .cover-brand h1 { margin: 0; font-size: 22pt; letter-spacing: -0.02em; }
  .cover-brand p {
    margin: 2px 0 0; font-size: 9pt; letter-spacing: 0.12em;
    text-transform: uppercase; color: #94a3b8;
  }
  .cover-hero { margin-top: 48px; }
  .cover-hero h2 {
    margin: 0 0 12px; font-size: 28pt; font-weight: 700;
    letter-spacing: -0.03em; line-height: 1.15;
  }
  .cover-hero p { margin: 0; max-width: 440px; font-size: 12pt; color: #cbd5e1; line-height: 1.5; }
  .cover-meta {
    display: flex; gap: 28px; font-size: 9pt; color: #94a3b8;
    border-top: 1px solid rgba(148,163,184,0.35); padding-top: 16px;
  }
  .cover-meta strong {
    color: #e2e8f0; display: block; font-size: 8pt;
    text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 2px;
  }
  .page { padding: 0 2mm; }
  .footer-note {
    margin-top: 8mm; padding-top: 3mm; border-top: 1px solid var(--border);
    font-size: 8pt; color: var(--muted); display: flex; justify-content: space-between;
  }
  h1.doc-h1 { display: none; }
  h2 {
    font-size: 14pt; color: var(--navy); margin: 22pt 0 8pt;
    padding-bottom: 4pt; border-bottom: 2px solid var(--accent); page-break-after: avoid;
  }
  h3 { font-size: 11.5pt; color: var(--navy-mid); margin: 14pt 0 6pt; page-break-after: avoid; }
  p { margin: 0 0 8pt; }
  p.muted { color: var(--muted); font-style: italic; margin-top: 18pt; }
  ul, ol { margin: 0 0 10pt; padding-left: 18pt; }
  li { margin-bottom: 3pt; }
  strong { color: var(--navy); }
  code {
    font-family: Consolas, "Courier New", monospace; font-size: 9pt;
    background: var(--surface); padding: 1px 5px; border-radius: 3px; border: 1px solid var(--border);
  }
  pre.flow {
    background: var(--navy); color: #e2e8f0; padding: 12pt 14pt; border-radius: 8px;
    font-size: 9pt; line-height: 1.55; page-break-inside: avoid;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  pre.flow code { background: none; border: none; color: inherit; padding: 0; }
  table { width: 100%; border-collapse: collapse; margin: 0 0 12pt; font-size: 9.5pt; }
  th, td { border: 1px solid var(--border); padding: 6pt 8pt; text-align: left; vertical-align: top; }
  th {
    background: var(--navy); color: #fff; font-weight: 600; font-size: 8.5pt;
    text-transform: uppercase; letter-spacing: 0.04em;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  tr:nth-child(even) td { background: var(--surface); }
  hr { border: none; border-top: 1px solid var(--border); margin: 16pt 0; }
  a { color: var(--accent); text-decoration: none; }
`

function findBrowser(): string {
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ]
  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  throw new Error('Chrome or Edge not found for PDF generation.')
}

async function main() {
  const md = await fs.readFile(mdPath, 'utf8')
  const body = mdToHtml(md)

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SHIP ERP — Client User Guide</title>
<style>${CSS}</style>
</head>
<body>
  <section class="cover">
    <div class="cover-brand">
      <div class="cover-mark">⚓</div>
      <div>
        <h1>SHIP ERP</h1>
        <p>Premium Management</p>
      </div>
    </div>
    <div class="cover-hero">
      <h2>Client User Guide</h2>
      <p>Complete shipping operations between Turkey and Lebanon — receiving, loads, arrival, delivery, collections, accounts, and reporting.</p>
    </div>
    <div class="cover-meta">
      <div><strong>Document</strong> Client System Guide</div>
      <div><strong>Audience</strong> Owners, managers &amp; staff</div>
      <div><strong>Version</strong> Current production system</div>
    </div>
  </section>
  <main class="page">
    ${body}
    <div class="footer-note">
      <span>Confidential — for client use</span>
      <span>SHIP ERP Client User Guide</span>
    </div>
  </main>
</body>
</html>`

  await fs.writeFile(htmlPath, html, 'utf8')

  const browser = findBrowser()
  const absHtml = path.resolve(htmlPath).replace(/\\/g, '/')
  const url = `file:///${absHtml}`

  execFileSync(
    browser,
    ['--headless=new', '--disable-gpu', `--print-to-pdf=${path.resolve(pdfPath)}`, '--no-pdf-header-footer', url],
    { stdio: 'inherit', timeout: 90_000 },
  )

  const stat = await fs.stat(pdfPath)
  console.log(`Wrote ${pdfPath} (${Math.round(stat.size / 1024)} KB)`)
  console.log(`HTML preview: ${htmlPath}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
