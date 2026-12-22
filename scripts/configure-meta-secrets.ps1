<#
.SYNOPSIS
  Generates cryptographically secure, independent secrets for Meta Lead Ads activation
  and uploads them directly to Vercel & GitHub Actions WITHOUT printing any secret value.

.DESCRIPTION
  Generates 4 independent 32-byte CSPRNG secrets:
    - META_WEBHOOK_VERIFY_TOKEN (dreamz-os Vercel production)
    - AUTOMATION_CRON_SECRET    (dreamz-os Vercel production + GitHub Actions secret)
    - CRON_SECRET               (dreamz-os Vercel production)
    - DREAMZ_INTELLIGENCE_API_KEY (dreamz-os Vercel production)
      + matching DREAMZ_OS_API_TOKEN (dreamz-intelligence Vercel production)

  Prompts securely (Read-Host -AsSecureString) for the freshly rotated Meta credentials
  if you pass -IncludeMetaCredentials so secrets never enter shell history or chat logs.

.EXAMPLE
  # Prerequisites: npx vercel login  (once) and gh auth login (already active)
  .\scripts\configure-meta-secrets.ps1
  .\scripts\configure-meta-secrets.ps1 -IncludeMetaCredentials
#>
param(
  [switch]$IncludeMetaCredentials
)

$ErrorActionPreference = 'Stop'

function New-CsprngSecret([int]$bytes = 32) {
  $buf = New-Object byte[] $bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($buf)
  } finally {
    $rng.Dispose()
  }
  return [Convert]::ToBase64String($buf).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Set-VercelSecret([string]$projectDir, [string]$key, [string]$value, [string]$env = 'production') {
  Push-Location $projectDir
  try {
    $value | npx vercel env add $key $env --sensitive --force | Out-Null
    Write-Host "  [OK] Vercel ($projectDir) -> $key ($env, sensitive)"
  } finally {
    Pop-Location
  }
}

$doDir = 'C:\AI-Workspace\dreamz-os'
$diDir = 'F:\dreamz-intelligence-phase1\dreamz-intelligence'

Write-Host 'Generating 4 independent 32-byte CSPRNG secrets (values never printed)...'
$verifyToken = New-CsprngSecret 32
$cronSecret = New-CsprngSecret 32
$vercelCronSecret = New-CsprngSecret 32
$intelApiKey = New-CsprngSecret 32

# Verify independence strictly in memory
if ($verifyToken -eq $cronSecret -or $verifyToken -eq $intelApiKey -or $cronSecret -eq $vercelCronSecret) {
  throw 'Generated secret collision detected (unexpected). Aborting.'
}

# Upload AUTOMATION_CRON_SECRET to GitHub Actions via stdin (never echoed)
$cronSecret | gh secret set AUTOMATION_CRON_SECRET -R Nyx-0s/dreamz-os | Out-Null
Write-Host '  [OK] GitHub Actions (Nyx-0s/dreamz-os) -> AUTOMATION_CRON_SECRET'

# Upload app-owned secrets to Vercel
Write-Host 'Uploading to Vercel (requires prior `npx vercel login` and project links)...'
Set-VercelSecret $doDir 'META_WEBHOOK_VERIFY_TOKEN' $verifyToken
Set-VercelSecret $doDir 'AUTOMATION_CRON_SECRET' $cronSecret
Set-VercelSecret $doDir 'CRON_SECRET' $vercelCronSecret
Set-VercelSecret $doDir 'DREAMZ_INTELLIGENCE_API_KEY' $intelApiKey
Set-VercelSecret $diDir 'DREAMZ_OS_API_TOKEN' $intelApiKey

if ($IncludeMetaCredentials) {
  Write-Host 'Enter FRESHLY ROTATED Meta credentials (hidden input — never printed or logged):'
  $secAppSecret = Read-Host -Prompt 'META_APP_SECRET' -AsSecureString
  $secSysToken = Read-Host -Prompt 'META_SYSTEM_USER_ACCESS_TOKEN' -AsSecureString
  $ptr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secAppSecret)
  $ptr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secSysToken)
  try {
    $appSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr1)
    $sysToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr2)
    if ($appSecret -eq $verifyToken -or $sysToken -eq $verifyToken) {
      throw 'META_WEBHOOK_VERIFY_TOKEN must differ from META_APP_SECRET and META_SYSTEM_USER_ACCESS_TOKEN.'
    }
    Set-VercelSecret $doDir 'META_APP_SECRET' $appSecret
    Set-VercelSecret $doDir 'META_SYSTEM_USER_ACCESS_TOKEN' $sysToken
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr1)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr2)
  }
}

Write-Host ''
Write-Host 'Done! Trigger a production redeploy of both Vercel projects so new env vars take effect.'
Write-Host 'Next: Copy META_WEBHOOK_VERIFY_TOKEN from Vercel only when registering the callback in Meta App Dashboard.'
