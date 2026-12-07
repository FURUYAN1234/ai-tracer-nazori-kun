$ErrorActionPreference = 'Stop'
try {
    if (-not $env:LOCALAPPDATA -or -not [IO.Path]::IsPathRooted($env:LOCALAPPDATA)) {
        throw 'Windows LOCALAPPDATA is unavailable.'
    }
    $homeDir = Join-Path $env:LOCALAPPDATA 'NazoriKun'
    $node = & (Join-Path $PSScriptRoot 'setup-windows-runtime.ps1') -Runtime Node -DataDir $homeDir -Offline:($args -contains '--offline')
    & $node (Join-Path $PSScriptRoot 'launch-windows.mjs') @args
    exit $LASTEXITCODE
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
