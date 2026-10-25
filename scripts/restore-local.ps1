#Requires -Version 5.1
<#
.SYNOPSIS
    Restore the local office ERP database from a .dump backup file.

.DESCRIPTION
    Drops and recreates the target database, then restores from a custom-format
    pg_dump file. The running stack's containers must be up before calling this.

    WARNING: All current data is replaced by the backup. Back up first if unsure.

.EXAMPLE
    .\scripts\restore-local.ps1 -BackupFile backups\ship_erp_local_2026-10-25_14-30.dump
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$BackupFile,

    [string]$EnvFile     = '.env.local',
    [string]$ComposeFile = 'docker-compose.local.yml'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# ── Validate backup file ─────────────────────────────────────
if (-not (Test-Path $BackupFile)) {
    Write-Error "Backup file not found: $BackupFile"
}
$BackupFile = Resolve-Path $BackupFile

# ── Read env vars ────────────────────────────────────────────
function Read-EnvFile([string]$Path) {
    $vars = @{}
    if (-not (Test-Path $Path)) { return $vars }
    foreach ($line in Get-Content $Path) {
        $line = $line.Trim()
        if ($line -match '^#' -or $line -eq '') { continue }
        $kv = $line -split '=', 2
        if ($kv.Count -eq 2) { $vars[$kv[0].Trim()] = $kv[1].Trim() }
    }
    return $vars
}

$env_vars = Read-EnvFile $EnvFile
$pgUser   = if ($env_vars['POSTGRES_USER'])     { $env_vars['POSTGRES_USER'] }     else { 'ship_erp' }
$pgDb     = if ($env_vars['POSTGRES_DB'])       { $env_vars['POSTGRES_DB'] }       else { 'ship_erp_local' }
$pgPass   = if ($env_vars['POSTGRES_PASSWORD']) { $env_vars['POSTGRES_PASSWORD'] } else { '' }

if (-not $pgPass) {
    Write-Error "POSTGRES_PASSWORD is not set in $EnvFile. Cannot restore."
}

# ── Confirm with the user ─────────────────────────────────────
Write-Host ""
Write-Host "WARNING: This will REPLACE all data in database '$pgDb' with the backup:"
Write-Host "  $BackupFile"
Write-Host ""
$confirm = Read-Host "Type YES to continue, anything else to cancel"
if ($confirm -ne 'YES') {
    Write-Host "Restore cancelled."
    exit 0
}

# ── Stop the API so nothing writes while we restore ──────────
Write-Host "Stopping api container..."
docker compose -f $ComposeFile stop api

$env:PGPASSWORD = $pgPass

# ── Drop and recreate the database ──────────────────────────
Write-Host "Recreating database..."
docker compose -f $ComposeFile exec -T db `
    psql -U $pgUser -d postgres -c "DROP DATABASE IF EXISTS ""$pgDb"";"
docker compose -f $ComposeFile exec -T db `
    psql -U $pgUser -d postgres -c "CREATE DATABASE ""$pgDb"" OWNER ""$pgUser"";"

# ── Restore ──────────────────────────────────────────────────
Write-Host "Restoring from $BackupFile ..."
Get-Content $BackupFile -Encoding Byte |
    docker compose -f $ComposeFile exec -T db `
        pg_restore -U $pgUser -d $pgDb --no-owner --role=$pgUser -F custom

if ($LASTEXITCODE -ne 0) {
    Write-Warning "pg_restore exited with code $LASTEXITCODE — some objects may not have restored cleanly."
} else {
    Write-Host "Restore complete."
}

# ── Restart the API ───────────────────────────────────────────
Write-Host "Restarting api container..."
docker compose -f $ComposeFile start api
Write-Host "Done. The app should be available at http://localhost shortly."
