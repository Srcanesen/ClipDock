# Decides and does the Windows install and uninstall. ClipDock-<version>-Setup.exe
# (clipdock.nsi) runs it as administrator with the PowerShell that Windows ships
# (5.1); the tests run it on temp folders. It keeps the rules of
# scripts/install-plugin.mjs. The text for the user goes to -MessageFile.
# Ordinary users may be able to write in Resolve's folders, so all work happens
# below -SafeFolder (Program Files), where only administrators can write.
param(
  [Parameter(Mandatory = $true)][ValidateSet('check', 'install', 'uninstall', 'tools')][string]$Action,
  [string]$Support = (Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'Blackmagic Design\DaVinci Resolve\Support'),
  [string]$ResolveApp = (Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Blackmagic Design\DaVinci Resolve'),
  [string]$SafeFolder = [Environment]::GetFolderPath('ProgramFiles'),
  [string]$ResolveProcess = 'Resolve',
  [string[]]$ToolFolders,
  [string]$MessageFile
)
$ErrorActionPreference = 'Stop'

$id = 'com.clipdock.app'
$native = 'WorkflowIntegration.node'
$payload = Join-Path $PSScriptRoot $id
$plugins = Join-Path $Support 'Workflow Integration Plugins'
$plugin = Join-Path $plugins $id
$work = Join-Path $SafeFolder '.__clipdock_setup'
$backup = Join-Path $work 'backup'
$checkedNative = Join-Path $work 'native'
$onWindows = $env:OS -eq 'Windows_NT'

function Send-Message([string]$text) {
  Write-Output $text
  if ($MessageFile) { [IO.File]::WriteAllText($MessageFile, $text, [Text.Encoding]::Unicode) }
}

function Stop-Setup([int]$code, [string]$text) {
  $problem = New-Object InvalidOperationException $text
  $problem.Data['code'] = $code
  throw $problem
}

# Attributes of the entry itself, so a link or junction is seen and not followed.
function Get-Entry([string]$path) {
  try { [IO.File]::GetAttributes($path) }
  catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] { $null }
}
function Test-Entry([string]$path) { $null -ne (Get-Entry $path) }
function Test-Kind([string]$path, [IO.FileAttributes]$kind) {
  $entry = Get-Entry $path
  $null -ne $entry -and ($entry -band $kind) -ne 0
}

# Windows 10 2004 and later can refuse every junction that an ordinary user made,
# for this whole process (policy 16, redirection trust). It closes the moment
# between a check and its use. Older Windows keeps the checks below.
function Enable-LinkGuard {
  if (-not $onWindows) { return }
  try {
    $env:TEMP = $env:TMP = $work # the compiler of Add-Type writes there
    $kernel = Add-Type -Name Kernel -Namespace ClipDock -PassThru -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool SetProcessMitigationPolicy(int policy, ref uint flags, IntPtr length);'
    [uint32]$enforce = 1
    if ($kernel::SetProcessMitigationPolicy(16, [ref]$enforce, [IntPtr]4)) { Write-Output 'Link guard: on' } else { Write-Output 'Link guard: not available' }
  } catch { Write-Output "Link guard: not available ($($_.Exception.Message))" }
}

# Remove-Item -Recurse in PowerShell 5.1 can delete through a junction. As the
# current folder of this process, $path cannot be renamed or replaced meanwhile.
function Remove-Tree([string]$path) {
  if (-not (Test-Entry $path)) { return }
  if (-not (Test-Kind $path Directory)) {
    if (-not (Test-Kind $path ReparsePoint)) { [IO.File]::SetAttributes($path, 'Normal') }
    [IO.File]::Delete($path)
    return
  }
  if (-not (Test-Kind $path ReparsePoint)) {
    [IO.Directory]::SetCurrentDirectory($path)
    $children = [IO.Directory]::GetFileSystemEntries($path)
    if (Test-Kind $path ReparsePoint) { throw "Changed during the work: $path" }
    foreach ($child in $children) { Remove-Tree $child }
    [IO.Directory]::SetCurrentDirectory((Split-Path $path))
  }
  [IO.Directory]::Delete($path, $false)
}

function Test-ClipDock([string]$folder) {
  $manifest = Join-Path $folder 'manifest.xml'
  if (-not (Test-Entry $manifest) -or (Test-Kind $manifest Directory) -or (Test-Kind $manifest ReparsePoint)) { return $false }
  $found = [regex]::Match([IO.File]::ReadAllText($manifest), '<Id>\s*([^<]*?)\s*</Id>')
  $found.Success -and $found.Groups[1].Value -ceq $id
}

function Find-Native {
  foreach ($folder in "$ResolveApp/Developer", "$ResolveApp/Support/Developer", "$Support/Developer") {
    $file = Join-Path $folder "Workflow Integrations/Examples/SamplePlugin/$native"
    if ((Test-Entry $file) -and -not (Test-Kind $file Directory) -and -not (Test-Kind $file ReparsePoint) -and (New-Object IO.FileInfo $file).Length -gt 0) { return $file }
  }
}

function Assert-ResolveClosed {
  if (Get-Process -Name $ResolveProcess -ErrorAction SilentlyContinue) {
    Stop-Setup 10 'DaVinci Resolve is open. Quit it, then try again. Nothing was changed.'
  }
}

function Assert-OwnFolder {
  $resolveFolder = Split-Path $Support
  foreach ($folder in (Split-Path $resolveFolder), $resolveFolder, $Support, $plugins, $plugin, $work) {
    if (Test-Kind $folder ReparsePoint) {
      Stop-Setup 13 "This folder is a link to another place: $folder`r`nSetup does not follow links. Replace the link with a real folder, then try again. Nothing was changed."
    }
  }
  if ((Test-Entry $plugin) -and (-not (Test-Kind $plugin Directory) -or
      ([IO.Directory]::GetFileSystemEntries($plugin).Length -gt 0 -and -not (Test-ClipDock $plugin)))) {
    Stop-Setup 12 "This folder does not belong to ClipDock: $plugin`r`nMove it somewhere else, then try again. Nothing was changed."
  }
}

function Assert-CanInstall {
  Assert-ResolveClosed
  Assert-OwnFolder
  if (Test-Entry $plugins) {
    foreach ($folder in [IO.Directory]::GetDirectories($plugins)) {
      if ((Split-Path $folder -Leaf) -ne $id -and (Test-ClipDock $folder)) {
        Stop-Setup 14 "There is a second copy of ClipDock: $folder`r`nMove it out of the Workflow Integration Plugins folder, then try again. Nothing was changed."
      }
    }
  }
  if (Test-Entry (Join-Path $plugins ".__clipdock_lock_$id")) {
    Stop-Setup 15 'An install from the ClipDock source code is running or did not finish. Run "npm run install:plugin" again to complete it. Nothing was changed.'
  }
  if (-not (Find-Native)) {
    Stop-Setup 11 "Setup did not find a file that ClipDock needs from DaVinci Resolve Studio ($native). Install DaVinci Resolve Studio from blackmagicdesign.com, open it once, quit it, then try again. The free edition cannot run ClipDock. Nothing was changed."
  }
}

# Hold the real plugin folder open as the current folder, then look for links
# again: from here Windows lets nobody rename it or a folder above it.
function Enter-Plugins {
  [void][IO.Directory]::CreateDirectory($plugins)
  [IO.Directory]::SetCurrentDirectory($plugins)
  Assert-OwnFolder
}

# The old version waits in $backup until the new one has passed its check. While
# a backup exists, what is in place did not pass: put the old one back, also
# after a setup that was cut off earlier. On failure the backup stays.
function Restore-Old {
  try {
    if (Test-Entry $backup) {
      if (Test-Entry $plugin) {
        Remove-Tree (Join-Path $work 'rejected')
        Move-Item -LiteralPath $plugin -Destination (Join-Path $work 'rejected')
      }
      Move-Item -LiteralPath $backup -Destination $plugin
    }
  } catch { Stop-NotUndone }
  Clear-Work
}
function Stop-NotUndone {
  Stop-Setup 22 "ClipDock was not installed correctly, and setup could not undo it. A version you had before is kept here: $backup`r`nQuit DaVinci Resolve and ClipDock, then run this setup again to put it back, before you copy ClipDock by hand."
}

# An administrator could read any file through a link that someone puts in place
# of the module. So look at the file that was really opened, and take it only
# when every user can read it anyway.
function Copy-Native([string]$source) {
  $in = [IO.File]::Open($source, 'Open', 'Read', 'Read')
  try {
    $plain = -not (Test-Kind $source ReparsePoint)
    if ($onWindows) {
      $rules = @($in.GetAccessControl().GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) |
          Where-Object { 'S-1-1-0', 'S-1-5-11', 'S-1-5-32-545' -contains $_.IdentityReference.Value -and ($_.FileSystemRights -band 1) })
      $plain = $plain -and $rules.Count -gt 0 -and -not ($rules | Where-Object { $_.AccessControlType -eq 'Deny' })
    }
    if (-not $plain) {
      Stop-Setup 17 "This file of DaVinci Resolve is not an ordinary file that every user can read, so ClipDock was not installed: $source`r`nInstall DaVinci Resolve Studio again, then try again. A version of ClipDock you had before is still in place."
    }
    $out = [IO.File]::Create($checkedNative)
    try { $in.CopyTo($out) } finally { $out.Dispose() }
  } finally { $in.Dispose() }
}

# The work is done at this point. A leftover is hidden from Resolve, and the
# next setup removes it.
function Clear-Work {
  try { Remove-Tree $work } catch { Write-Output "Left behind: $work" }
}

function Get-Files([string]$folder) {
  $full = [IO.Path]::GetFullPath($folder)
  $files = [IO.Directory]::GetFiles($full, '*', 'AllDirectories') | ForEach-Object { $_.Substring($full.Length + 1) }
  , @($files | Where-Object { $_ -cne $native } | Sort-Object)
}

function Assert-Files([string]$folder) {
  $expected = Get-Files $payload
  $same = $expected.Length -gt 0 -and ($expected -join '|') -ceq ((Get-Files $folder) -join '|')
  $pairs = @($expected | ForEach-Object { , @((Join-Path $payload $_), (Join-Path $folder $_)) }) + , @($checkedNative, (Join-Path $folder $native))
  foreach ($pair in $pairs) {
    if (-not $same) { break }
    $same = (Test-Entry $pair[1]) -and -not (Test-Kind $pair[1] ReparsePoint) -and
      (Get-FileHash -LiteralPath $pair[0]).Hash -eq (Get-FileHash -LiteralPath $pair[1]).Hash
  }
  if (-not $same) {
    Stop-Setup 21 'The installed files do not match this setup, so ClipDock was not installed. A version you had before is still in place. Download the setup again and retry.'
  }
}

function Install-Plugin {
  Assert-CanInstall
  $source = Find-Native
  Enter-Plugins
  [void][IO.Directory]::CreateDirectory($work)
  Enable-LinkGuard
  Restore-Old
  try {
    [void][IO.Directory]::CreateDirectory($work)
    $stage = Join-Path $work 'stage'
    Copy-Item -LiteralPath $payload -Destination $stage -Recurse -Force
    Copy-Native $source
    # New files get the rights of Program Files: users read, administrators write.
    Copy-Item -LiteralPath $checkedNative -Destination (Join-Path $stage $native)
    Assert-Files $stage
    Assert-ResolveClosed
    Enter-Plugins
    if (Test-Entry $plugin) { Move-Item -LiteralPath $plugin -Destination $backup }
    Move-Item -LiteralPath $stage -Destination $plugin
    try { Assert-Files $plugin }
    catch {
      $rejection = $_
      try { Move-Item -LiteralPath $plugin -Destination (Join-Path $work 'rejected') } catch { Stop-NotUndone }
      throw $rejection
    }
    # Passed. One rename ends the claim of the backup before it is deleted.
    if (Test-Entry $backup) { Move-Item -LiteralPath $backup -Destination (Join-Path $work 'old') }
  } catch {
    $cause = $_
    if ($cause.Exception.Data['code'] -eq 22) { throw $cause }
    Restore-Old
    if ($cause.Exception.Data['code']) { throw $cause }
    Stop-Setup 20 "ClipDock could not be copied into Resolve's plugin folder. A version you had before is still in place. Quit DaVinci Resolve and ClipDock, check that the disk has free space, then try again.`r`n$($cause.Exception.Message)"
  }
  Clear-Work
  Write-Output "Installed and verified: $plugin"
}

function Uninstall-Plugin {
  Assert-ResolveClosed
  Assert-OwnFolder
  if (-not (Test-Entry $plugins)) { return }
  Enter-Plugins
  [void][IO.Directory]::CreateDirectory($work)
  Enable-LinkGuard
  Restore-Old
  if (-not (Test-Entry $plugin)) { return }
  [void][IO.Directory]::CreateDirectory($work)
  # One rename first: a file in use stops it before anything is deleted.
  try { Move-Item -LiteralPath $plugin -Destination (Join-Path $work 'removed') }
  catch {
    Clear-Work
    Stop-Setup 20 "ClipDock is in use and was not removed. Quit DaVinci Resolve and ClipDock, then try again.`r`n$($_.Exception.Message)"
  }
  Clear-Work
  Write-Output "Removed: $plugin"
}

# The commands of the README for the tools that ClipDock would not find.
function Get-MissingTools {
  $commands = [ordered]@{
    'yt-dlp'     = 'winget install --id yt-dlp.yt-dlp --exact --scope user'
    'gallery-dl' = 'py -3 -m pip install --user gallery-dl'
    'ffmpeg'     = 'winget install --id Gyan.FFmpeg --exact --scope user'
    'deno'       = 'winget install --id DenoLand.Deno --exact --scope user'
  }
  $folders = $ToolFolders
  if (-not $folders) {
    $winget = "$env:LOCALAPPDATA\Microsoft\WinGet"
    $folders = @($env:Path -split ';') + @(
      "$winget\Links", "$winget\Packages\*", "$winget\Packages\*\*", "$winget\Packages\*\*\bin",
      "$env:ProgramFiles\WinGet\Links", "$env:ProgramFiles\ffmpeg\bin", "$env:ProgramFiles\yt-dlp", "$env:ProgramFiles\gallery-dl",
      "$env:LOCALAPPDATA\yt-dlp", "$env:LOCALAPPDATA\gallery-dl", "$env:USERPROFILE\bin", "$env:USERPROFILE\.deno\bin",
      "$env:APPDATA\Python\Python3*\Scripts",
      "$env:LOCALAPPDATA\Packages\PythonSoftwareFoundation.Python.*\LocalCache\local-packages\Python3*\Scripts")
  }
  foreach ($tool in $commands.Keys) {
    $found = $folders | Where-Object { $_ -and (Test-Path "$_/$tool.exe" -ErrorAction SilentlyContinue) }
    if (-not $found) { $commands[$tool] }
  }
}

try {
  switch ($Action) {
    'check' { Assert-CanInstall }
    'install' { Install-Plugin }
    'uninstall' { Uninstall-Plugin }
    'tools' { Send-Message (@(Get-MissingTools) -join "`r`n") }
  }
  exit 0
} catch {
  $code = $_.Exception.Data['code']
  if ($code) { Send-Message $_.Exception.Message; exit $code }
  Send-Message "Setup stopped on an unexpected error. Nothing was changed.`r`n$($_.Exception.Message)"
  exit 1
}
