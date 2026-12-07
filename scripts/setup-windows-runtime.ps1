param(
    [Parameter(Mandatory = $true)][ValidateSet('Node', 'Clip')][string]$Runtime,
    [Parameter(Mandatory = $true)][string]$DataDir,
    [switch]$Offline
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1')
$manifest = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'windows-runtimes.json') | ConvertFrom-Json
$downloads = Join-Path $DataDir 'runtime-downloads'
[void][IO.Directory]::CreateDirectory($downloads)

function Find-InstalledNode([string]$architecture) {
    $package = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../package.json') | ConvertFrom-Json
    $requirement = [string]$package.engines.node
    if ($requirement -notmatch '^>=\s*(\d+\.\d+(?:\.\d+)?)$') { return }
    $minimum = [version]$Matches[1]
    foreach ($entry in Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue) {
        $path = $entry.Source
        if (-not [IO.Path]::IsPathRooted($path) -or $path -match '[\\/]WindowsApps[\\/]' -or
            -not (Test-Path -LiteralPath $path -PathType Leaf)) { continue }
        try {
            $identity = & $path -p 'process.versions.node + String.fromCharCode(124) + process.arch' 2>$null
            if ($LASTEXITCODE -ne 0 -or $identity -notmatch '^(\d+\.\d+\.\d+)\|(x64|arm64)$') { continue }
            if ([version]$Matches[1] -ge $minimum -and $Matches[2] -eq $architecture) { return $path }
        } catch {
            continue
        }
    }
}
function Test-Artifact($path, $sha256) {
    (Test-Path -LiteralPath $path -PathType Leaf) -and
        (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -eq $sha256
}

function Get-Artifact($asset) {
    $uri = [Uri]$asset.url
    if ($asset.file -notmatch '^[a-zA-Z0-9_.-]+\.(exe|zip|whl)$' -or $asset.sha256 -notmatch '^[a-f0-9]{64}$' -or
        $uri.Scheme -ne 'https' -or $uri.Host -notin @('nodejs.org', 'www.python.org', 'files.pythonhosted.org')) {
        throw 'Invalid Windows runtime download metadata.'
    }
    $file = Join-Path $downloads $asset.file
    if (Test-Artifact $file $asset.sha256) { return $file }
    if ($Offline) { throw "The verified download for $($asset.file) is unavailable offline. Connect to the internet and start Nazori-kun again." }

    $temp = "$file.pending"
    [Console]::Error.WriteLine("Downloading $($asset.file)...")
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $uri -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 60 -OutFile $temp
        if (-not (Test-Artifact $temp $asset.sha256)) { throw "SHA-256 verification failed for $($asset.file)." }
        Move-Item -LiteralPath $temp -Destination $file -Force
    } finally {
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
    }
    $file
}

function Test-ClipRuntime($directory) {
    $python = Join-Path $directory 'python.exe'
    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) { return $false }
    $ErrorActionPreference = 'Continue'
    $ready = & $python -I -B (Join-Path $PSScriptRoot 'clip_export.py') --probe 2>$null
    $LASTEXITCODE -eq 0 -and $ready -eq 'ready'
}

# The OS releases this lock even after interruption. Its empty file is kept so
# waiting processes always open the same lock instead of racing a deletion.
$lockFile = Join-Path $DataDir "setup-$Runtime.lock"
$deadline = [DateTime]::UtcNow.AddMinutes(10)
while ($true) {
    try {
        $lock = [IO.File]::Open($lockFile, 'OpenOrCreate', 'ReadWrite', 'None')
        break
    } catch [IO.IOException] {
        if ([DateTime]::UtcNow -ge $deadline -or ($_.Exception.HResult -band 0xffff) -ne 32) { throw }
        Start-Sleep -Milliseconds 300
    }
}

try {
    if ($Runtime -eq 'Node') {
        $arch = $env:PROCESSOR_ARCHITECTURE
        if ($env:PROCESSOR_ARCHITEW6432) { $arch = $env:PROCESSOR_ARCHITEW6432 }
        if ($arch -eq 'AMD64') { $asset = $manifest.node.x64 }
        elseif ($arch -eq 'ARM64' -and [Environment]::OSVersion.Version.Build -ge 22000) { $asset = $manifest.node.arm64 }
        else { throw 'Nazori-kun requires 64-bit Windows on x64, or Windows 11 on ARM64.' }

        $runtimeDir = Join-Path $DataDir "node-$($manifest.node.version)-$($arch.ToLowerInvariant())"
        $node = Join-Path $runtimeDir 'node.exe'
        if (-not (Test-Artifact $node $asset.sha256)) {
            $nodeArch = if ($arch -eq 'AMD64') { 'x64' } else { 'arm64' }
            $installedNode = Find-InstalledNode $nodeArch
            if ($installedNode) {
                [Console]::Error.WriteLine('Reusing an installed Node.js supported by Nazori-kun.')
                return $installedNode
            }
            $file = Get-Artifact $asset
            [void][IO.Directory]::CreateDirectory($runtimeDir)
            $temp = "$node.pending"
            Copy-Item -LiteralPath $file -Destination $temp -Force
            if (-not (Test-Artifact $temp $asset.sha256)) { throw 'SHA-256 verification failed while installing Node.js.' }
            Move-Item -LiteralPath $temp -Destination $node -Force
        }
        return $node
    }

    if ($manifest.clip.directory -notmatch '^clip-runtime-[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$') {
        throw 'Invalid private Python runtime directory.'
    }
    $target = Join-Path $DataDir $manifest.clip.directory
    if (Test-ClipRuntime $target) { return }
    $stage = "$target.pending"
    # Both paths are fixed children of the app's private data directory.
    foreach ($path in @($target, $stage)) {
        $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Expected an ordinary runtime directory at $path."
        }
    }
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    [void][IO.Directory]::CreateDirectory($stage)
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory((Get-Artifact $manifest.clip.python), $stage)
        $packages = Join-Path $stage 'site-packages'
        [void][IO.Directory]::CreateDirectory($packages)
        foreach ($wheel in $manifest.clip.wheels) {
            [IO.Compression.ZipFile]::ExtractToDirectory((Get-Artifact $wheel), $packages)
        }
        # The embeddable runtime ignores global Python paths and user site-packages.
        Add-Content -LiteralPath (Join-Path $stage 'python313._pth') -Value 'site-packages' -Encoding ascii
        if (-not (Test-ClipRuntime $stage)) { throw 'The private Python runtime could not start CLIP export.' }
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
        [IO.Directory]::Move($stage, $target)
    } finally {
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    }
} finally {
    $lock.Dispose()
}
