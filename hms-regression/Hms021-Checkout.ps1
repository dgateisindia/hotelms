$ErrorActionPreference = 'Stop'
$previousDb = $env:DB_NAME
Push-Location -LiteralPath (Join-Path (Split-Path -Parent $PSScriptRoot) 'backend')

try {
    $env:DB_NAME = 'hotelmstwo_hms070_restore_1d30aa021c'
    Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Hms021-Checkout.js') -Raw | node
    if ($LASTEXITCODE -ne 0) {
        throw 'The rollback-only checkout regression stopped.'
    }
} finally {
    if ($null -eq $previousDb) {
        Remove-Item Env:DB_NAME -ErrorAction SilentlyContinue
    } else {
        $env:DB_NAME = $previousDb
    }
    Pop-Location
}
