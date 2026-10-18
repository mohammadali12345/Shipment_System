<#
  Rehearses pending migrations on a RESTORED COPY of the real database, inside the isolated Postgres (port 5433).
  Nothing here writes to the real database: it only READS it (pg_dump) and restores into a throwaway
  database named rehearsal_<label> on 127.0.0.1:5433.

  Steps: dump real -> restore copy -> record every account balance and key counts -> run `prisma migrate deploy`
  on the copy -> run the integrity checks -> compare balances before and after -> report.
  Usage:  powershell -File scripts/rehearse-migration.ps1 -Label phase1
#>
param([Parameter(Mandatory = $true)][string]$Label)
$ErrorActionPreference = 'Stop'
# The password of the ISOLATED test Postgres (port 5433) is not in the code: it is read from the git-ignored file .env.isolated
function Get-IsolatedSetting([string]$Name) {
  $file = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.isolated'
  if (Test-Path $file) {
    $line = Get-Content $file | Where-Object { $_ -like "$Name=*" } | Select-Object -First 1
    if ($line) { return ($line -replace "^$Name=", '').Trim() }
  }
  return $null
}
$isolatedPgPassword = Get-IsolatedSetting 'ISOLATED_PG_PASSWORD'
if (-not $isolatedPgPassword) { throw 'Add ISOLATED_PG_PASSWORD=<password of the isolated test Postgres on port 5433> to the git-ignored file .env.isolated in the project root.' }
$pg = "C:\Program Files\PostgreSQL\15\bin"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# --- read the real connection from .env without printing it
$line = (Get-Content .env | Select-String '^DATABASE_URL=').Line
$m = [regex]::Match($line, '://([^:]+):([^@]+)@[^:/]+:(\d+)/([^?"]+)')
if (-not $m.Success) { throw 'Could not read DATABASE_URL from .env' }
$realUser = $m.Groups[1].Value; $realPass = $m.Groups[2].Value; $realPort = $m.Groups[3].Value; $realDb = $m.Groups[4].Value
if ($realPort -eq '5433') { throw 'Refused: .env points to the isolated server; expected the real database.' }

$stamp = Get-Date -Format 'yyyyMMdd'
$dump = Join-Path $root "backups\ship_erp_before_${Label}_$stamp.dump"
if (-not (Test-Path $dump)) {
  $env:PGPASSWORD = $realPass
  & "$pg\pg_dump.exe" -h 127.0.0.1 -p $realPort -U $realUser -Fc -f $dump $realDb
  if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed' }
  Write-Host "Backup written: $dump ($((Get-Item $dump).Length) bytes)"
} else { Write-Host "Backup already exists: $dump" }

# --- restore into a throwaway database on the isolated server
$env:PGPASSWORD = $isolatedPgPassword
$port = & "$pg\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d postgres -t -A -c "select inet_server_port()"
if ($port.Trim() -ne '5433') { throw 'Refused: isolated server not on 5433.' }
$copy = "rehearsal_$Label"
& "$pg\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d postgres -c "DROP DATABASE IF EXISTS $copy WITH (FORCE);" -c "CREATE DATABASE $copy;"
& "$pg\pg_restore.exe" -h 127.0.0.1 -p 5433 -U postgres -d $copy --no-owner --no-privileges $dump
if ($LASTEXITCODE -gt 1) { throw 'pg_restore failed' }

$balances = "select coalesce(a.label,a.type::text)||'|'||a.id, round(coalesce(sum(l.debit-l.credit),0),2) from accounts a left join ledger_entries l on l.account_id=a.id group by a.id, a.label, a.type order by 1"
$counts = "select 'customers',count(*) from customers union all select 'shipments',count(*) from shipments union all select 'deliveries',count(*) from deliveries union all select 'collections',count(*) from collections union all select 'ledger_entries',count(*) from ledger_entries union all select 'expenses',count(*) from expenses union all select 'receivings',count(*) from receivings union all select 'invoices',count(*) from invoices union all select 'audit_logs',count(*) from audit_logs order by 1"
function Snap($db) { @((& "$pg\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d $db -t -A -c $balances), (& "$pg\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d $db -t -A -c $counts)) -join "`n" }
$before = Snap $copy

# --- apply pending migrations to the copy only
$env:DATABASE_URL = "postgresql://postgres:$isolatedPgPassword@127.0.0.1:5433/$copy"
npx prisma migrate deploy
if ($LASTEXITCODE -ne 0) { throw 'MIGRATION FAILED on the rehearsal copy. The real database was not touched.' }
$after = Snap $copy

if ($before -ne $after) { Write-Host 'DIFFERENCE between balances/counts before and after the migration:'; Compare-Object ($before -split "`n") ($after -split "`n") | Out-String | Write-Host; throw 'Rehearsal FAILED: data changed.' }
Write-Host "Rehearsal PASSED: every account balance and record count identical before and after on the restored copy ($copy)."
Remove-Item Env:PGPASSWORD, Env:DATABASE_URL -ErrorAction SilentlyContinue
