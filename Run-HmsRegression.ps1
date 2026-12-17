[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$DraftNavigation,

    [Parameter(Mandatory)]
    [string]$DuplicateSubmit,

    [Parameter(Mandatory)]
    [string]$NotificationBadge,

    [Parameter(Mandatory)]
    [string]$Checkout
)

$ErrorActionPreference = 'Stop'

$checks = @(
    @{ Id = 'HMS-053'; Path = $DraftNavigation }
    @{ Id = 'HMS-054'; Path = $DuplicateSubmit }
    @{ Id = 'HMS-060'; Path = $NotificationBadge }
    @{ Id = 'HMS-021'; Path = $Checkout }
)

foreach ($check in $checks) {
    $item = Get-Item -LiteralPath $check.Path
    if ($item.PSIsContainer -or $item.Extension -ne '.ps1') {
        throw "Expected a PowerShell script for $($check.Id)."
    }
    $check.Path = $item.FullName
}

$failed = @()
foreach ($check in $checks) {
    Write-Host "=== $($check.Id) ==="
    $escapedPath = $check.Path.Replace("'", "''")
    $command = '& { $ErrorActionPreference = ''Stop''; try { & ''' +
        $escapedPath + '''; if (-not $?) { exit 1 }; exit 0 } ' +
        'catch { Write-Host $_.ToString(); exit 1 } }'
    $encoded = [Convert]::ToBase64String(
        [Text.Encoding]::Unicode.GetBytes($command)
    )

    $output = & powershell.exe -NoProfile -EncodedCommand $encoded |
        Tee-Object -Variable checkOutput
    $exitCode = $LASTEXITCODE
    $output | Out-Host

    $passPattern = '^\s*PASS\s*\|\s*' + [regex]::Escape($check.Id) + '\s*\|'
    if ($exitCode -ne 0 -or -not ($checkOutput -match $passPattern)) {
        $failed += $check.Id
        Write-Host "FAIL | $($check.Id) | exit=$exitCode"
    }
}

if ($failed.Count -gt 0) {
    throw ('HMS regression checks failed: ' + ($failed -join ', '))
}

# AUTH-017: Frontend auth regression
& {
param([string]$ProjectRoot)

Push-Location (Join-Path $ProjectRoot 'frontend')
try {
    $jestRunner = '.\node_modules\react-scripts\bin\react-scripts.js'
    $authTest = 'src/AuthRegression.test.js'

    if (!(Test-Path -LiteralPath $jestRunner) -or !(Test-Path -LiteralPath $authTest)) {
        throw 'STOP | AUTH-017 | frontend test runner or auth regression file is missing.'
    }

    node $jestRunner test --watchAll=false --runInBand --runTestsByPath $authTest
    if ($LASTEXITCODE -ne 0) {
        throw 'STOP | AUTH-017 | frontend auth regression failed.'
    }

    Write-Host 'PASS | AUTH-017 | frontend auth regression passed'
} finally {
    Pop-Location
}
} $PSScriptRoot

Write-Host 'PASS | HMS smoke suite | four existing checks and auth regression passed'
