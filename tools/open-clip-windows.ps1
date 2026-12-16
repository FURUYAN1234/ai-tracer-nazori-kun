# Open an existing local CLIP copy without passing mixed separators to PAINT.
[CmdletBinding()]
param([Parameter(Mandatory, Position = 0)][string]$LiteralPath)

$ErrorActionPreference = 'Stop'
if ($LiteralPath -notmatch '^[A-Za-z]:[\\/]') {
    throw 'Specify an absolute local drive path to a .clip file.'
}
$path = [System.IO.Path]::GetFullPath($LiteralPath)
if ([System.IO.Path]::GetExtension($path) -ine '.clip' -or $path.Substring(2).Contains(':')) {
    throw 'Select a .clip file.'
}
$drive = [System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($path))
if ($drive.DriveType -ne [System.IO.DriveType]::Fixed) {
    throw 'Copy the CLIP file to a local fixed drive first.'
}
$file = Get-Item -LiteralPath $path
if ($file -isnot [System.IO.FileInfo]) {
    throw 'Expected a regular file.'
}
$editor = Join-Path $env:ProgramFiles 'CELSYS\CLIP STUDIO 1.5\CLIP STUDIO PAINT\CLIPStudioPaint.exe'
if (-not (Test-Path -LiteralPath $editor -PathType Leaf)) {
    throw 'CLIP STUDIO PAINT was not found in its default installation folder.'
}
Start-Process -FilePath $editor -ArgumentList ('"' + $file.FullName + '"')
