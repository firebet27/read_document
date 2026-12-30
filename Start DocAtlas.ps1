param(
  [switch]$SampleOne
)

$ErrorActionPreference = 'Stop'
$AppRoot = $PSScriptRoot
$DataRoot = Join-Path $AppRoot '.docatlas'
$PidFile = Join-Path $DataRoot 'server.pid'
$OutLog = Join-Path $DataRoot 'server.log'
$ErrorLog = Join-Path $DataRoot 'server-error.log'

Set-Location -LiteralPath $AppRoot
New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null

try {
  $health = Invoke-RestMethod 'http://127.0.0.1:8765/health' -TimeoutSec 2
  if ($health.ok) {
    Start-Process 'http://127.0.0.1:8765'
    exit 0
  }
} catch {
  # Start a new local server below.
}

if (-not (Test-Path -LiteralPath (Join-Path $AppRoot 'dist\client\index.html'))) {
  if (-not (Test-Path -LiteralPath (Join-Path $AppRoot 'node_modules'))) {
    & npm install
    if ($LASTEXITCODE -ne 0) { throw 'Unable to install the DocAtlas interface dependencies.' }
  }
  & npm run build
  if (-not (Test-Path -LiteralPath (Join-Path $AppRoot 'dist\client\index.html'))) {
    throw 'Unable to build the DocAtlas interface.'
  }
}

$serverScript = Join-Path $AppRoot 'server.py'
$arguments = @('"{0}"' -f $serverScript) + @('--port', '8765')
if ($SampleOne) { $arguments += '--sample-one' }

$python = Get-Command python.exe -All -ErrorAction SilentlyContinue |
  Where-Object { $_.Source -notlike '*\Microsoft\WindowsApps\python.exe' } |
  Select-Object -First 1 -ExpandProperty Source
if (-not $python) {
  $bundledPython = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
  if (Test-Path -LiteralPath $bundledPython -PathType Leaf) {
    $python = $bundledPython
  } else {
    $python = Get-Command python.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
  }
}
if (-not $python) { throw 'DocAtlas requires Python 3.11 or later.' }

$process = Start-Process -FilePath $python `
  -ArgumentList $arguments `
  -WorkingDirectory $AppRoot `
  -WindowStyle Hidden `
  -RedirectStandardOutput $OutLog `
  -RedirectStandardError $ErrorLog `
  -PassThru

Set-Content -LiteralPath $PidFile -Value $process.Id

for ($attempt = 0; $attempt -lt 160 -and -not $process.HasExited; $attempt++) {
  Start-Sleep -Milliseconds 250
  try {
    $health = Invoke-RestMethod 'http://127.0.0.1:8765/health' -TimeoutSec 1
    if ($health.ok) {
      Start-Process 'http://127.0.0.1:8765'
      exit 0
    }
  } catch {
    # Keep waiting while the local database starts.
  }
}

throw "DocAtlas failed to start. See $ErrorLog"
