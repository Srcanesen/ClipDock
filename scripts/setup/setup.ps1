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
$backupList = Join-Path $work 'backup.txt'
$stageList = Join-Path $work 'stage.txt'
$passed = Join-Path $work 'passed'
# A folder of this run only, so a leftover that is still in use is in nobody's way.
$run = Join-Path $work ([IO.Path]::GetRandomFileName())
$checkedNative = Join-Path $run 'native'
$rejected = Join-Path $run 'rejected'
$earlier = 'Nothing was installed.'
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

# Why the first file below $folder that cannot be deleted now cannot: another
# program has it open, also as a loaded module, or Windows gives another reason.
function Find-Obstacle([string]$folder) {
  foreach ($path in [IO.Directory]::GetFileSystemEntries($folder)) {
    if (Test-Kind $path ReparsePoint) { continue }
    if (Test-Kind $path Directory) {
      $obstacle = Find-Obstacle $path
      if ($obstacle) { return $obstacle }
      continue
    }
    $access = if (Test-Kind $path ReadOnly) { 'Read' } else { 'ReadWrite' }
    try { [IO.File]::Open($path, 'Open', $access, 'None').Dispose() }
    catch {
      $reason = $_.Exception.GetBaseException()
      if (32, 33 -contains ($reason.HResult -band 0xFFFF)) { return "Another program has this file open: $path" }
      return "This file cannot be changed: $path`r`n$($reason.Message)"
    }
  }
}

# One rename of the whole folder, or no change at all. Move-Item in PowerShell
# 5.1 goes on file by file when that rename fails, and tears the folder apart at
# the first open file. Virus scanners hold new files for a moment, so try again.
# -WhenFree also refuses a file that could be renamed now but not deleted later.
function Move-Folder([string]$from, [string]$to, [switch]$WhenFree) {
  if ([IO.Path]::GetPathRoot($from) -ne [IO.Path]::GetPathRoot($to)) { Stop-OtherDisk }
  for ($try = 1; ; $try++) {
    try {
      if ($WhenFree -and (Find-Obstacle $from)) { throw 'A file is in use.' }
      [IO.Directory]::Move($from, $to)
      return
    } catch {
      $reason = $_.Exception.GetBaseException()
      if (($reason.HResult -band 0xFFFF) -eq 17) { Stop-OtherDisk } # ERROR_NOT_SAME_DEVICE
      if ($try -lt 10) { Start-Sleep -Milliseconds 200; continue }
      $obstacle = Find-Obstacle $from
      if ($obstacle) { throw $obstacle }
      throw "This folder could not be moved: $from`r`n$($reason.Message)"
    }
  }
}
function Stop-OtherDisk {
  $byHand = if ($Action -eq 'uninstall') { "To remove ClipDock, delete this folder by hand: $plugin" } else { 'The zip file on the ClipDock release page has the steps to install ClipDock by hand.' }
  Stop-Setup 24 "The plugin folder of DaVinci Resolve and the folder $SafeFolder are on different disks. This setup cannot work across disks. Nothing was changed.`r`n$byHand"
}

function Get-Contents([string]$folder, [string]$prefix = '', [switch]$Hash) {
  foreach ($path in [IO.Directory]::GetFileSystemEntries($folder)) {
    $name = $prefix + (Split-Path $path -Leaf)
    if (Test-Kind $path ReparsePoint) { "$name|link" }
    elseif (Test-Kind $path Directory) { "$name|folder"; Get-Contents $path "$name/" -Hash:$Hash }
    elseif ($Hash) { "$name|$((Get-FileHash -LiteralPath $path).Hash)" }
    else { "$name|$((New-Object IO.FileInfo $path).Length)" }
  }
}

# The last line shows that the list was written to its end.
function Get-List([string]$folder, [switch]$Hash) { (@(Get-Contents $folder -Hash:$Hash) + 'end') -join "`n" }
function Test-List([string]$list, [string]$folder, [switch]$Hash) {
  (Test-Entry $list) -and (Test-Kind $folder Directory) -and -not (Test-Kind $folder ReparsePoint) -and
    [IO.File]::ReadAllText($list) -ceq (Get-List $folder -Hash:$Hash)
}

# On the disk before the next step begins, also when the power fails.
function Save-Text([string]$path, [string]$text) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($text)
  $file = [IO.File]::Create($path)
  try { $file.Write($bytes, 0, $bytes.Length); $file.Flush($true) } finally { $file.Dispose() }
}
function Test-Passed { (Test-Entry $passed) -and [IO.File]::ReadAllText($passed) -ceq 'passed' }

function Test-ClipDock([string]$folder) {
  $manifest = Join-Path $folder 'manifest.xml'
  if (-not (Test-Entry $manifest) -or (Test-Kind $manifest Directory) -or (Test-Kind $manifest ReparsePoint)) { return $false }
  $file = $null
  try {
    $file = [IO.File]::Open($manifest, 'Open', 'Read', 'ReadWrite, Delete')
    $settings = New-Object Xml.XmlReaderSettings
    $settings.DtdProcessing = 'Prohibit'
    $settings.XmlResolver = $null
    $xml = New-Object Xml.XmlDocument
    $xml.XmlResolver = $null
    $xml.Load([Xml.XmlReader]::Create($file, $settings))
    $ids = $xml.SelectNodes('/BlackmagicDesign/Plugin/Id')
    $ids.Count -eq 1 -and $ids.Item(0).InnerText.Trim() -ceq $id
  } catch { $false } # what cannot be read is not ours
  finally { if ($file) { $file.Dispose() } }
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
    Stop-Setup 12 "This folder does not belong to ClipDock, or its manifest.xml cannot be read: $plugin`r`nMove it somewhere else, then try again. Nothing was changed."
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

# The old version waits in $backup until the new one has passed its check, which
# $passed records: from then on the backup is only something to delete. Without
# that record, what is in place did not pass: put the old one back, also after a
# setup that was cut off earlier. On failure the backup stays, and so does what
# is in place. What this setup did not put there is never moved.
function Restore-Old {
  if ((Test-Entry $backup) -and -not (Test-Passed)) {
    if (-not (Test-List $backupList $backup)) {
      Stop-Setup 23 "Setup found an older copy of ClipDock and cannot prove that it is complete: $backup`r`nSetup did not use or delete it. Move this folder somewhere else, for example to your desktop, then run the ClipDock setup again. It installs ClipDock without this copy."
    }
    $moved = $false
    try {
      if (Test-Entry $plugin) {
        if (-not (Test-List $stageList $plugin -Hash)) {
          Stop-Setup 25 "Setup does not recognize this as its own copy, so it was left as it is: $plugin`r`nThe version of ClipDock you had before is kept here: $backup`r`nMove the first one somewhere else, then run the ClipDock setup again to put your version back."
        }
        [void][IO.Directory]::CreateDirectory($run)
        Move-Folder $plugin $rejected
        $moved = $true
      }
      Move-Folder $backup $plugin
    } catch {
      if ($_.Exception.Data['code']) { throw }
      $cause = $_.Exception.Message
      if ($moved) { try { Move-Folder $rejected $plugin } catch { $cause += "`r`n$($_.Exception.Message)" } }
      Stop-NotUndone $cause
    }
  }
  Clear-Work
}
function Stop-NotUndone([string]$cause) {
  $next = if (Test-List $backupList $backup) {
    "A version you had before is kept here: $backup`r`nQuit DaVinci Resolve and ClipDock, then run this setup again to put it back, before you copy ClipDock by hand."
  } else { "This copy did not pass its check: $plugin`r`nQuit DaVinci Resolve and ClipDock, then run this setup again to replace it." }
  Stop-Setup 22 "ClipDock was not installed correctly, and setup could not undo it. $next`r`n$cause"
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
      Stop-Setup 17 "This file of DaVinci Resolve is not an ordinary file that every user can read, so ClipDock was not installed: $source`r`nInstall DaVinci Resolve Studio again, then try again. $earlier"
    }
    $out = [IO.File]::Create($checkedNative)
    try { $in.CopyTo($out) } finally { $out.Dispose() }
  } finally { $in.Dispose() }
}

# The work is done at this point. A leftover is hidden from Resolve, and the
# next setup removes it. $passed goes after the backup that it speaks about.
function Clear-Work {
  try { Remove-Tree $backup; Remove-Tree $passed; Remove-Tree $work }
  catch { Write-Output "A file is still in use. This folder stays until the next setup, or until you delete it after a restart: $work" }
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
    Stop-Setup 21 "The installed files do not match this setup, so ClipDock was not installed. $earlier Download the setup again and retry."
  }
}

function Install-Plugin {
  Assert-CanInstall
  $source = Find-Native
  Enter-Plugins
  [void][IO.Directory]::CreateDirectory($work)
  Enable-LinkGuard
  Restore-Old
  if (Test-ClipDock $plugin) { $script:earlier = 'A version you had before is still in place.' }
  # A new backup next to an old record would count as passed.
  if ((Test-Entry $backup) -or (Test-Entry $passed)) {
    Stop-Setup 20 "Setup could not delete the older copy that the last update left behind: $work`r`nQuit DaVinci Resolve and ClipDock, or restart Windows, then try again. $earlier"
  }
  try {
    [void][IO.Directory]::CreateDirectory($run)
    $stage = Join-Path $run 'stage'
    Copy-Item -LiteralPath $payload -Destination $stage -Recurse -Force
    Copy-Native $source
    # New files get the rights of Program Files: users read, administrators write.
    Copy-Item -LiteralPath $checkedNative -Destination (Join-Path $stage $native)
    Assert-Files $stage
    Assert-ResolveClosed
    Enter-Plugins
    if (Test-Entry $plugin) {
      Save-Text $backupList (Get-List $plugin)
      Save-Text $stageList (Get-List $stage -Hash)
      Move-Folder $plugin $backup -WhenFree
    }
    Move-Folder $stage $plugin
    try { Assert-Files $plugin }
    catch {
      $rejection = $_
      try { Move-Folder $plugin $rejected }
      catch {
        $why = $_.Exception.Message
        # It is still our copy. List it as it is now, so the next setup knows it.
        try { Save-Text $stageList (Get-List $plugin -Hash) } catch { $why += "`r`n$($_.Exception.Message)" }
        Stop-NotUndone $why
      }
      throw $rejection
    }
    if (Test-Entry $backup) { Save-Text $passed 'passed' }
  } catch {
    $cause = $_
    if ($cause.Exception.Data['code'] -eq 22) { throw $cause }
    # A failure after the record was written does not undo the new version.
    if (-not (Test-Passed)) {
      Restore-Old
      if ($cause.Exception.Data['code']) { throw $cause }
      Stop-Setup 20 "ClipDock could not be copied into Resolve's plugin folder. $earlier Quit DaVinci Resolve and ClipDock, check that the disk has free space, then try again.`r`n$($cause.Exception.Message)"
    }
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
  [void][IO.Directory]::CreateDirectory($run)
  # One rename first: a file in use stops it before anything is deleted.
  try { Move-Folder $plugin (Join-Path $run 'removed') -WhenFree }
  catch {
    Clear-Work
    if ($_.Exception.Data['code']) { throw }
    Stop-Setup 20 "ClipDock was not removed. Quit DaVinci Resolve and ClipDock, then try again.`r`n$($_.Exception.Message)"
  }
  Write-Output "Removed from DaVinci Resolve: $plugin"
  Clear-Work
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
  Send-Message "Setup stopped on an unexpected error. Run it again to complete or undo its work.`r`n$($_.Exception.Message)"
  exit 1
}
