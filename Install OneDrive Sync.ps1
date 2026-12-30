# Install the DocAtlas import for the current user. No password or elevation.
$ErrorActionPreference = 'Stop'
$taskName = 'DocAtlas - OneDrive technical documents'
$script = Join-Path $PSScriptRoot 'onedrive_sync.py'
$python = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\pythonw.exe'
if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
  $python = Get-Command pythonw.exe -All | Where-Object { $_.Source -notlike '*\WindowsApps\*' } | Select-Object -First 1 -ExpandProperty Source
}
if (-not $python -or -not (Test-Path -LiteralPath $script -PathType Leaf)) {throw 'Missing pythonw.exe or onedrive_sync.py'}
$account = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute $python -Argument ('"{0}"' -f $script) -WorkingDirectory $PSScriptRoot
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$interval = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(15) -RepetitionInterval (New-TimeSpan -Minutes 15)
$login = New-ScheduledTaskTrigger -AtLogOn -User $account
$options = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
$previous = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($previous -and ($previous.Actions.Arguments -ne $action.Arguments)) {throw 'Task name is already in use.'}
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($interval, $login) -Principal $principal -Settings $options -Description 'Copy reviewed technical documents from the local OneDrive to DocAtlas on F every 15 minutes.' -Force | Select-Object TaskName,State
