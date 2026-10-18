<#
  Starts the application against the ISOLATED test database only (API on 3002, screens on 5175), for browser tests and
  manual checks. It never touches the real database or the real ports (3001 and 5173).
  It refuses to start unless the isolated Postgres (port 5433) answers and the database name ends with _test.
  Usage (from the project root):  powershell -File scripts/start-isolated-stack.ps1
  Stop with Ctrl+C. The database is NOT reset: run scripts/reset-isolated-test-db.ps1 first if you want fresh data.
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
$env:PGPASSWORD = $isolatedPgPassword
$port = & "$pg\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d ship_erp_test -t -A -c "select inet_server_port()"
if ($port.Trim() -ne '5433') { throw "Refused: the isolated database did not answer on port 5433 (got '$port')." }
Remove-Item Env:PGPASSWORD

$root = Split-Path -Parent $PSScriptRoot
$env:DATABASE_URL = "postgresql://postgres:$isolatedPgPassword@127.0.0.1:5433/ship_erp_test"
$env:PORT = '3002'
# A clean checkout has no .env: give this throw-away stack its own random session secret (new on every start).
if (-not $env:JWT_SECRET) {
  $bytes = New-Object byte[] 48
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $env:JWT_SECRET = [Convert]::ToBase64String($bytes).Replace('+','x').Replace('/','y').Replace('=','z')
}
$env:CORS_ORIGIN = 'http://127.0.0.1:5175'
$env:RATE_LIMIT_MAX = '1000000'
$env:VITE_API_PROXY_TARGET = 'http://127.0.0.1:3002'

$api = Start-Process -PassThru -WindowStyle Hidden -WorkingDirectory (Join-Path $root 'server') powershell -ArgumentList '-NoProfile', '-Command', 'npx tsx src/index.ts'
$web = Start-Process -PassThru -WindowStyle Hidden -WorkingDirectory $root powershell -ArgumentList '-NoProfile', '-Command', 'npx vite --port 5175 --host 127.0.0.1'
Write-Host 'Isolated stack starting: API http://127.0.0.1:3002, screens http://127.0.0.1:5175 (test database only).'
try {
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep 1
    try { if ((Invoke-WebRequest 'http://127.0.0.1:3002/ready' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) { break } } catch { }
  }
  Write-Host 'Ready. Press Ctrl+C to stop.'
  Wait-Process -Id $api.Id
} finally {
  foreach ($p in @($api, $web)) { if ($p -and -not $p.HasExited) { taskkill /T /F /PID $p.Id | Out-Null } }
}
