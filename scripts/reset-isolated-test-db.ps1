<#
  Recreates the ISOLATED test database (ship_erp_test on port 5433) from scratch:
  drop, create, apply every migration, seed the development data.
  It refuses to run against anything else. It never touches the real database (ship_erp, port 5432).
  Usage (from the project root):  powershell -File scripts/reset-isolated-test-db.ps1
#>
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
$testUrl = "postgresql://postgres:$isolatedPgPassword@127.0.0.1:5433/ship_erp_test"
$env:PGPASSWORD = $isolatedPgPassword

$port = & "$pg\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d postgres -t -A -c "select inet_server_port()"
if ($port.Trim() -ne '5433') { throw "Refused: the server on 127.0.0.1:5433 reports port '$port'." }

& "$pg\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d postgres -c "DROP DATABASE IF EXISTS ship_erp_test WITH (FORCE);" -c "CREATE DATABASE ship_erp_test;"
$env:DATABASE_URL = $testUrl
# The test accounts' password is NOT in the code: a random one is made once and kept in the git-ignored file .env.isolated
$isolatedFile = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.isolated'
if (-not (Test-Path $isolatedFile)) {
  $bytes = New-Object byte[] 18
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $pw = 'Iso-' + [Convert]::ToBase64String($bytes).Replace('+','x').Replace('/','y').Replace('=','z') + '!1'
  Set-Content -Path $isolatedFile -Value "SEED_PASSWORD=$pw" -Encoding ascii
  Write-Host "Created $isolatedFile (git-ignored) with a random password for the isolated test accounts."
}
$env:SEED_PASSWORD = ((Get-Content $isolatedFile | Where-Object { $_ -like 'SEED_PASSWORD=*' }) -replace '^SEED_PASSWORD=','').Trim()
# The seed loads the server's settings, which need a session secret; a clean checkout has no .env, so give it a throw-away one.
if (-not $env:JWT_SECRET) {
  $jwtBytes = New-Object byte[] 48
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($jwtBytes)
  $env:JWT_SECRET = [Convert]::ToBase64String($jwtBytes).Replace('+','x').Replace('/','y').Replace('=','z')
}
npx prisma migrate deploy
npx prisma db seed
Remove-Item Env:SEED_PASSWORD
Remove-Item Env:JWT_SECRET -ErrorAction SilentlyContinue
Remove-Item Env:PGPASSWORD
Write-Host 'Isolated test database recreated.'
