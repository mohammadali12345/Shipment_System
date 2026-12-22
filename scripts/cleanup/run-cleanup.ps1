<#
  SKY CARGO — clear operational data from ONE explicitly approved database.

  What it does, in order (it stops at the first problem):
    1. Checks the target: database name, host and port must match what you typed, and you must type
       the confirmation phrase exactly:  CLEAR OPERATIONAL DATA IN <database>
    2. Counts every table (before).
    3. Takes a backup with pg_dump (custom format) into backups\.
    4. Proves the backup: restores it into a throw-away database on the same server, compares the row
       count of every table with the live database, then drops the throw-away database.
    5. Runs clear-operational-data.sql in ONE transaction (it checks itself and rolls back on any problem).
    6. Counts every table (after) and writes a report next to the backup.

  It never seeds or creates business records. It does not touch migrations.

  Example (rehearsal on a disposable copy of the isolated test database):
    $env:PGPASSWORD = '<postgres password>'
    powershell -ExecutionPolicy Bypass -File scripts\cleanup\run-cleanup.ps1 `
      -PgHost 127.0.0.1 -Port 5433 -Database ship_erp_cleanup_rehearsal `
      -Confirm 'CLEAR OPERATIONAL DATA IN ship_erp_cleanup_rehearsal'

  Production/staging: only with the owner's separate written approval, from a machine that can reach
  that database, and with -AllowRemoteHost. See docs/redesign/OPERATIONAL_DATA_CLEANUP_PLAN.md.
#>
param(
  [Parameter(Mandatory = $true)][string]$Database,
  [Parameter(Mandatory = $true)][string]$Confirm,
  [string]$PgHost = '127.0.0.1',
  [int]$Port = 5433,
  [string]$User = 'postgres',
  [string]$PgBin = 'C:\Program Files\PostgreSQL\15\bin',
  [switch]$AllowRemoteHost,
  [switch]$SkipRestoreCheck
)
throw "Replaced by scripts/cleanup/clear-business-data.mjs (this one does not know the newer tables)."
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$sql = Join-Path $PSScriptRoot 'clear-operational-data.sql'
$psql = Join-Path $PgBin 'psql.exe'
$pgDump = Join-Path $PgBin 'pg_dump.exe'
$pgRestore = Join-Path $PgBin 'pg_restore.exe'

# ---------------------------------------------------------------- 1. target checks
$expectedPhrase = "CLEAR OPERATIONAL DATA IN $Database"
if ($Confirm -cne $expectedPhrase) { throw "Refused: the confirmation must be exactly: $expectedPhrase" }
if (-not $env:PGPASSWORD) { throw 'Refused: set $env:PGPASSWORD for this database first (it is never stored by this script).' }
if (@('127.0.0.1', 'localhost', '::1') -notcontains $PgHost -and -not $AllowRemoteHost) {
  throw "Refused: $PgHost is not this computer. Remote databases need -AllowRemoteHost and the owner's written approval."
}
if ($Database -eq 'ship_erp' -and $Port -eq 5432 -and -not $AllowRemoteHost) {
  Write-Warning 'Target is the main local database ship_erp on 5432. Continue only if the owner approved clearing THIS database.'
}

function Invoke-Psql([string]$Db, [string]$Query) {
  $out = & $psql -h $PgHost -p $Port -U $User -d $Db -At -F '|' -v ON_ERROR_STOP=1 -c $Query
  if ($LASTEXITCODE -ne 0) { throw "psql failed on $Db" }
  return $out
}
function Get-TableCounts([string]$Db) {
  $tables = Invoke-Psql $Db "select tablename from pg_tables where schemaname='public' order by 1"
  $counts = [ordered]@{}
  foreach ($t in $tables) { if ($t) { $counts[$t] = [int64](Invoke-Psql $Db "select count(*) from public.""$t""") } }
  return $counts
}

$reported = Invoke-Psql $Database 'select current_database() || ''|'' || inet_server_port()'
if ($reported -ne "$Database|$Port") { throw "Refused: server reports '$reported', expected '$Database|$Port'." }

# ---------------------------------------------------------------- 2. before counts
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $root 'backups'
New-Item -ItemType Directory -Force $backupDir | Out-Null
$backup = Join-Path $backupDir "${Database}_before_operational_clear_$stamp.dump"
$report = Join-Path $backupDir "${Database}_operational_clear_$stamp.report.txt"
Write-Host "Counting tables in $Database ..."
$before = Get-TableCounts $Database

# ---------------------------------------------------------------- 3. backup
Write-Host "Backing up to $backup ..."
& $pgDump -h $PgHost -p $Port -U $User -Fc -f $backup $Database
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $backup)) { throw 'Backup failed. Nothing was changed.' }
$entries = (& $pgRestore --list $backup | Select-String 'TABLE DATA').Count
if ($entries -lt 1) { throw 'Backup unreadable (no table data entries). Nothing was changed.' }

# ---------------------------------------------------------------- 4. prove the backup
if (-not $SkipRestoreCheck) {
  $check = "${Database}_backupcheck_$($stamp -replace '-', '_')"
  Write-Host "Restoring the backup into $check to prove it ..."
  Invoke-Psql 'postgres' "create database ""$check""" | Out-Null
  try {
    $ErrorActionPreference = 'Continue'
    & $pgRestore -h $PgHost -p $Port -U $User -d $check --no-owner $backup 2>&1 | ForEach-Object { "$_" }
    $restoreExit = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($restoreExit -ne 0) { throw 'Restore of the backup failed. Nothing was changed.' }
    $restored = Get-TableCounts $check
    foreach ($t in $before.Keys) {
      if ($restored[$t] -ne $before[$t]) { throw "Backup check failed on $t (live $($before[$t]), restored $($restored[$t])). Nothing was changed." }
    }
    Write-Host "Backup verified: $($before.Count) tables, row counts identical."
  } finally {
    Invoke-Psql 'postgres' "drop database if exists ""$check"" with (force)" | Out-Null
  }
}

# ---------------------------------------------------------------- 5. clear
Write-Host 'Clearing operational data (one transaction) ...'
# psql prints NOTICEs on stderr; Windows PowerShell would treat that as fatal, so judge by the exit code only.
$ErrorActionPreference = 'Continue'
& $psql -h $PgHost -p $Port -U $User -d $Database -v ON_ERROR_STOP=1 -v "expected_db=$Database" -f $sql 2>&1 | ForEach-Object { "$_" }
$clearExit = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($clearExit -ne 0) { throw "Clean-up failed and was rolled back. The database is as it was. Backup: $backup" }

# ---------------------------------------------------------------- 6. report
$after = Get-TableCounts $Database
$lines = @("SKY CARGO operational data clean-up", "Database: $Database on ${PgHost}:$Port", "When: $(Get-Date -Format o)", "Backup: $backup (verified: $(-not $SkipRestoreCheck))", '', ('{0,-30} {1,10} {2,10}' -f 'table', 'before', 'after'))
foreach ($t in $before.Keys) { $lines += ('{0,-30} {1,10} {2,10}' -f $t, $before[$t], $after[$t]) }
$lines | Set-Content -Encoding utf8 $report
$lines | Write-Host
Write-Host "Report: $report"
