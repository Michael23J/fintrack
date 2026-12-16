<#
FinTrack database backup for Windows (PowerShell 5.1 or newer). Uses pg_dump/pg_restore/psql from
the local PostgreSQL installation and scripts/db-backup.js.

  .\db-backup.ps1                  Back up now (asks for the connection string; nothing is shown).
  .\db-backup.ps1 -RestoreCheck    Back up, restore the file into a scratch database on this PC and
                                   compare every table with the source.
  .\db-backup.ps1 -SaveUrl         Store the connection string encrypted for this Windows user (DPAPI),
                                   so later runs and the daily task do not ask for it.
  .\db-backup.ps1 -Register        Run a backup every day at 21:00 with Task Scheduler (-SaveUrl first).
  .\db-backup.ps1 -Unregister      Remove that daily task.

Backups go to %USERPROFILE%\FinTrack-backups, never into the repository: they contain users'
e-mail addresses, password hashes and money records. The newest 14 backups are kept.
#>
param(
  [switch]$SaveUrl,
  [switch]$RestoreCheck,
  [switch]$Register,
  [switch]$Unregister,
  [switch]$Scheduled,
  [string]$BackupDir = (Join-Path $env:USERPROFILE 'FinTrack-backups'),
  [string]$Report = '',
  [int]$Keep = 14,
  [string]$At = '21:00'
)
$ErrorActionPreference = 'Stop'
$TaskName = 'FinTrack daily database backup'
$UrlFile = Join-Path $BackupDir 'connection-string.dpapi'
$LogFile = Join-Path $BackupDir 'backup-log.txt'

function Read-Secret([string]$prompt) {
  $secure = Read-Host -AsSecureString $prompt
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

function Read-SavedUrl {
  $secure = Get-Content -Path $UrlFile | ConvertTo-SecureString # DPAPI: only this Windows user on this PC
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

function Test-ConnectionString([string]$url) {
  $url = $url.Trim()
  if ($url -notmatch '^postgres(ql)?://') {
    throw 'That is not a postgresql:// connection string. Nothing was changed.'
  }
  return $url
}

if ($Unregister) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Removed the scheduled task '$TaskName'." -ForegroundColor Green
  exit 0
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

if ($SaveUrl) {
  $url = Test-ConnectionString (Read-Secret 'Paste the Neon DIRECT connection string (nothing is shown)')
  ConvertTo-SecureString $url -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -Path $UrlFile -Encoding ascii
  $url = $null
  Write-Host "Saved, encrypted for Windows user $env:USERNAME on this PC: $UrlFile" -ForegroundColor Green
  exit 0
}

if ($Register) {
  if (-not (Test-Path $UrlFile)) {
    throw 'Run .\db-backup.ps1 -SaveUrl first: the scheduled task cannot ask for the connection string.'
  }
  $taskArgs = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" -Scheduled -BackupDir `"$BackupDir`" -Keep $Keep"
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArgs
  $trigger = New-ScheduledTaskTrigger -Daily -At $At
  # StartWhenAvailable: if the PC was off at that time, the backup runs soon after it is switched on.
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Description 'FinTrack: pg_dump of the live database to %USERPROFILE%\FinTrack-backups (scripts/db-backup.ps1)' -Force | Out-Null
  Write-Host "Registered '$TaskName': every day at $At (runs while you are signed in to Windows)." -ForegroundColor Green
  Write-Host "Results are appended to $LogFile" -ForegroundColor Green
  exit 0
}

if (Test-Path $UrlFile) {
  $url = Read-SavedUrl
} elseif ($Scheduled) {
  Add-Content -Path $LogFile -Value "$((Get-Date).ToUniversalTime().ToString('s'))Z FAILED no saved connection string (run -SaveUrl)"
  exit 1
} else {
  $url = Test-ConnectionString (Read-Secret 'Paste the Neon DIRECT connection string (nothing is shown)')
}

if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
  $found = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1
  if (-not $found) { throw 'pg_dump was not found. Install PostgreSQL 18 client tools.' }
  $env:PG_BIN = $found.DirectoryName
}

$nodeArgs = @((Join-Path $PSScriptRoot 'db-backup.js'), '--out-dir', $BackupDir, '--keep', "$Keep")
if ($RestoreCheck) { $nodeArgs += '--restore-check' }
if ($Report) { $nodeArgs += @('--report', $Report) }

$env:BACKUP_DATABASE_URL = $url
try {
  & node @nodeArgs
  $code = $LASTEXITCODE
} finally {
  Remove-Item Env:BACKUP_DATABASE_URL -ErrorAction SilentlyContinue
  $url = $null
}
exit $code
