#Requires -Version 5.1
<#
.SYNOPSIS
    Back up the local office ERP database to a timestamped .dump file.

.DESCRIPTION
    Uses pg_dump inside the running db container to create a custom-format dump.
    Saves files to .\backups\ relative to the project root.
    Run from the project root directory.

.EXAMPLE
    .\scripts\backup-local.ps1
    .\scripts\backup-local.ps1 -EnvFile .env.local -BackupDir D:\Backups\ERP
#>
param(
    [string]$EnvFile    = '.env.local',
    [string]$BackupDir  = 'backups',
    [string]$ComposeFile = 'docker-compose.local.yml'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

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
    Write-Error "POSTGRES_PASSWORD is not set in $EnvFile. Cannot create backup."
}

# ── Ensure backup directory exists ──────────────────────────
if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir | Out-Null
    Write-Host "Created backup directory: $BackupDir"
}

# ── Build output filename ────────────────────────────────────
$timestamp  = Get-Date -Format 'yyyy-MM-dd_HH-mm'
$backupFile = Join-Path $BackupDir "${pgDb}_${timestamp}.dump"

# ── Run pg_dump inside the db container ──────────────────────
Write-Host "Starting backup → $backupFile"
$env:PGPASSWORD = $pgPass
docker compose -f $ComposeFile exec -T db `
    pg_dump -U $pgUser -d $pgDb -F custom -Z 6 |
    Set-Content -Path $backupFile -Encoding Byte

if ($LASTEXITCODE -ne 0) {
    Remove-Item -Path $backupFile -ErrorAction SilentlyContinue
    Write-Error "pg_dump failed (exit $LASTEXITCODE). No backup was saved."
}

$sizeMb = [math]::Round((Get-Item $backupFile).Length / 1MB, 2)
Write-Host "Backup complete: $backupFile ($sizeMb MB)"
Write-Host "Keep this file safe — copy it to an external drive or cloud storage."
