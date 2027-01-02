<#
.SYNOPSIS
  Generates cryptographically secure, independent secrets for Meta Lead Ads activation,
  uploads them directly to Vercel (explicit project IDs) and GitHub Actions, checks every
  subprocess exit code, and verifies key presence WITHOUT ever printing secret values.

.EXAMPLE
  # Prerequisites:
  #   1. npx vercel login
  #   2. gh auth login (already active for Nyx-0s)
  #   3. Optional -IncludeMetaCredentials for freshly rotated Meta App Secret & System User token
  .\scripts\configure-meta-secrets.ps1
  .\scripts\configure-meta-secrets.ps1 -IncludeMetaCredentials
#>
param(
  [switch]$IncludeMetaCredentials,
  [switch]$SkipGitHubIfAlreadySet
)

$ErrorActionPreference = 'Stop'

$TeamId    = 'team_fh81TYh1AFIFJpBnyecfA4Rl'
$DoProjId  = 'prj_t7vBbAl1w7NBGj3NxmO4UN3KhRaq'
$DiProjId  = 'prj_3BpDpbqODjl7cqNKUpfepNGEdPM8'
$GhRepo    = 'Nyx-0s/dreamz-os'
$DoDir     = 'C:\AI-Workspace\dreamz-os'
$DiDir     = 'F:\dreamz-intelligence-phase1\dreamz-intelligence'

function Assert-LastExit([string]$label) {
  if ($LASTEXITCODE -ne 0) {
    throw "$label failed with exit code $LASTEXITCODE"
  }
}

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

function Ensure-VercelLink([string]$projectDir, [string]$projectName, [string]$expectedProjectId) {
  if (-not (Test-Path $projectDir)) {
    throw "Project directory not found: $projectDir"
  }
  $linkFile = Join-Path $projectDir '.vercel\project.json'
  if (Test-Path $linkFile) {
    $meta = Get-Content $linkFile -Raw | ConvertFrom-Json
    if ($meta.projectId -eq $expectedProjectId -and $meta.orgId -eq $TeamId) {
      Write-Host "  [OK] Verified existing Vercel link: $projectName ($expectedProjectId)"
      return
    }
    throw "Mismatched .vercel/project.json in $projectDir (found projectId=$($meta.projectId), expected $expectedProjectId)."
  }

  Push-Location $projectDir
  try {
    Write-Host "  Linking $projectDir -> $projectName ($expectedProjectId)..."
    npx vercel link --yes --project $projectName --scope $TeamId
    Assert-LastExit "vercel link ($projectName)"
  } finally {
    Pop-Location
  }

  if (-not (Test-Path $linkFile)) {
    throw "Vercel link did not create $linkFile"
  }
  $meta = Get-Content $linkFile -Raw | ConvertFrom-Json
  if ($meta.projectId -ne $expectedProjectId) {
    throw "Linked projectId mismatch for $projectName (got $($meta.projectId), expected $expectedProjectId)."
  }
  Write-Host "  [OK] Linked and verified: $projectName ($expectedProjectId)"
}

function Set-VercelSecret([string]$projectDir, [string]$projectName, [string]$key, [string]$value, [string]$env = 'production') {
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw "Refusing to upload empty value for $key to $projectName"
  }
  Push-Location $projectDir
  try {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      $out = $value | npx vercel env add $key --environment $env --sensitive --force 2>&1
      $addExit = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
    }
    if ($addExit -ne 0) {
      throw "vercel env add failed for $projectName/$key ($env): exit code $addExit`n$($out -join "`n")"
    }

    # Verify key presence (names only — never decrypt values)
    $prevEap2 = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      $lsOut = npx vercel env ls $env 2>&1
      $lsExit = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap2
    }
    if ($lsExit -ne 0) {
      throw "vercel env ls verification failed for $projectName ($env): exit code $lsExit"
    }
    if (-not (($lsOut -join "`n") -match "(?m)^\s*$([regex]::Escape($key))\b")) {
      throw "Verification failed: $key not listed in $projectName ($env) after upload."
    }

    Write-Host "  [OK] Verified in Vercel ($projectName / $env / sensitive): $key"
  } finally {
    Pop-Location
  }
}

Write-Host '1. Preflighting GitHub and Vercel CLI authentication...'
gh auth status | Out-Null
Assert-LastExit 'gh auth status'

$whoami = npx vercel whoami 2>&1
if ($LASTEXITCODE -ne 0) {
  throw "Vercel CLI is not authenticated. Run 'npx vercel login' first, then re-run this script.`n$($whoami -join "`n")"
}
Write-Host "  [OK] Vercel CLI authenticated."

Write-Host '2. Verifying Vercel project links by exact project ID...'
Ensure-VercelLink $DoDir 'dreamz-os' $DoProjId
Ensure-VercelLink $DiDir 'dreamz-intelligence' $DiProjId

Write-Host '3. Generating 7 independent 32-byte CSPRNG secrets in memory (values never printed)...'
$verifyToken      = New-CsprngSecret 32
$cronSecret       = New-CsprngSecret 32
$vercelCronSecret = New-CsprngSecret 32
$intelApiKey      = New-CsprngSecret 32
$diAuthSecret     = New-CsprngSecret 32
$diEncryptionKey  = New-CsprngSecret 32
$diInternalJobKey = New-CsprngSecret 32

$uniqueCount = @($verifyToken, $cronSecret, $vercelCronSecret, $intelApiKey, $diAuthSecret, $diEncryptionKey, $diInternalJobKey | Select-Object -Unique).Count
if ($uniqueCount -ne 7) {
  throw 'Generated secret collision detected. Aborting.'
}

Write-Host '4. Uploading & verifying GitHub Actions secret...'
$existingGhSecrets = (gh secret list -R $GhRepo 2>&1)
Assert-LastExit "gh secret list ($GhRepo)"
$hasCronInGh = ($existingGhSecrets -join "`n") -match '(?m)^AUTOMATION_CRON_SECRET\b'

if ($hasCronInGh -and $SkipGitHubIfAlreadySet) {
  Write-Host '  [SKIP] AUTOMATION_CRON_SECRET already exists in GitHub Actions (note: ensure it matches Vercel!).'
} else {
  $cronSecret | gh secret set AUTOMATION_CRON_SECRET -R $GhRepo
  Assert-LastExit "gh secret set AUTOMATION_CRON_SECRET ($GhRepo)"
  $verifyGh = (gh secret list -R $GhRepo 2>&1)
  Assert-LastExit "gh secret list verification ($GhRepo)"
  if (-not (($verifyGh -join "`n") -match '(?m)^AUTOMATION_CRON_SECRET\b')) {
    throw "Verification failed: AUTOMATION_CRON_SECRET missing from $GhRepo secrets after upload."
  }
  Write-Host "  [OK] Verified in GitHub Actions ($GhRepo): AUTOMATION_CRON_SECRET"
}

Write-Host '5. Uploading & verifying Vercel production secrets...'
Set-VercelSecret $DoDir 'dreamz-os' 'META_WEBHOOK_VERIFY_TOKEN'   $verifyToken
Set-VercelSecret $DoDir 'dreamz-os' 'AUTOMATION_CRON_SECRET'      $cronSecret
Set-VercelSecret $DoDir 'dreamz-os' 'CRON_SECRET'                 $vercelCronSecret
Set-VercelSecret $DoDir 'dreamz-os' 'DREAMZ_INTELLIGENCE_API_KEY' $intelApiKey
Set-VercelSecret $DiDir 'dreamz-intelligence' 'DREAMZ_OS_API_TOKEN'        $intelApiKey
Set-VercelSecret $DiDir 'dreamz-intelligence' 'AUTH_SECRET'                $diAuthSecret
Set-VercelSecret $DiDir 'dreamz-intelligence' 'CREDENTIALS_ENCRYPTION_KEY' $diEncryptionKey
Set-VercelSecret $DiDir 'dreamz-intelligence' 'INTERNAL_JOB_SECRET'        $diInternalJobKey

if ($IncludeMetaCredentials) {
  Write-Host '6. Enter FRESHLY ROTATED Meta credentials (hidden input — never printed or logged):'
  $secAppSecret = Read-Host -Prompt 'META_APP_SECRET' -AsSecureString
  $secSysToken  = Read-Host -Prompt 'META_SYSTEM_USER_ACCESS_TOKEN' -AsSecureString
  $ptr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secAppSecret)
  $ptr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secSysToken)
  try {
    $appSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr1)
    $sysToken  = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr2)
    if ([string]::IsNullOrWhiteSpace($appSecret) -or [string]::IsNullOrWhiteSpace($sysToken)) {
      throw 'Meta credentials cannot be empty.'
    }
    if ($appSecret -eq $verifyToken -or $sysToken -eq $verifyToken) {
      throw 'META_WEBHOOK_VERIFY_TOKEN must differ from META_APP_SECRET and META_SYSTEM_USER_ACCESS_TOKEN.'
    }
    Set-VercelSecret $DoDir 'dreamz-os' 'META_APP_SECRET'               $appSecret
    Set-VercelSecret $DoDir 'dreamz-os' 'META_SYSTEM_USER_ACCESS_TOKEN' $sysToken
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr1)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr2)
  }
}

Write-Host ''
Write-Host 'ALL CHECKED UPLOADS SUCCEEDED AND WERE VERIFIED BY KEY NAME.'
Write-Host 'Trigger production redeploys on both Vercel projects so new env vars become active.'
