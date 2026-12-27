; ClipDock-<version>-Setup.exe. scripts/package-installers.mjs passes DIST, VERSION
; and OUT. This file is only the window around setup.ps1, which decides and
; does everything in Resolve's plugin folder.
Unicode true
ManifestDPIAware true
!include MUI2.nsh
!include LogicLib.nsh
!include x64.nsh

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ClipDock"

Name "ClipDock"
OutFile "${OUT}"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
BrandingText "ClipDock ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "ClipDock"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey FileDescription "ClipDock Setup"
VIAddVersionKey LegalCopyright "MIT License"

Var Message
Var Commands

!define MUI_ICON "clipdock.ico"
!define MUI_UNICON "clipdock.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "sidebar.bmp"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Install ClipDock ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "ClipDock is a panel for DaVinci Resolve Studio.$\r$\n$\r$\nQuit DaVinci Resolve before you continue.$\r$\n$\r$\nSetup copies ClipDock and one file from your own DaVinci Resolve into Resolve's plugin folder. An older ClipDock is replaced. Your downloads, settings, History and keys stay as they are."
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckBeforeInstall
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "ClipDock is installed"
!define MUI_FINISHPAGE_TEXT "Restart DaVinci Resolve, then open$\r$\nWorkspace > Workflow Integrations > ClipDock.$\r$\n$\r$\n$Message"
!define MUI_PAGE_CUSTOMFUNCTION_SHOW ShowCommands
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; RunSetup <action>: the exit code is in $0, the text for the user in $Message.
; Sysnative is the 64-bit system folder as this 32-bit program sees it.
!macro RunSetup un
Function ${un}RunSetup
  Pop $1
  Delete "$PLUGINSDIR\message.txt"
  nsExec::ExecToLog '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\setup.ps1" -Action $1 -MessageFile "$PLUGINSDIR\message.txt"'
  Pop $0
  StrCpy $Message ""
  ClearErrors
  FileOpen $2 "$PLUGINSDIR\message.txt" r
  ${IfNot} ${Errors}
    ${Do}
      FileReadUTF16LE $2 $3
      ${If} ${Errors}
        ${ExitDo}
      ${EndIf}
      StrCpy $Message "$Message$3"
    ${Loop}
    FileClose $2
  ${ElseIf} $0 != 0
    StrCpy $Message "Windows PowerShell did not run, so Setup cannot continue. Your computer may block scripts. The zip file on the ClipDock release page has the steps to install by hand."
  ${EndIf}
  ClearErrors
FunctionEnd

Function ${un}Prepare
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "ClipDock needs 64-bit Windows." /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "Global\ClipDockSetup") p .r1 ?e'
  Pop $0
  ${If} $0 = 183 ; ERROR_ALREADY_EXISTS
  ${OrIf} $1 = 0
    MessageBox MB_OK|MB_ICONSTOP "ClipDock Setup is already open." /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  SetRegView 64
  InitPluginsDir
  File "/oname=$PLUGINSDIR\setup.ps1" "setup.ps1"
FunctionEnd
!macroend
!insertmacro RunSetup ""
!insertmacro RunSetup "un."

Function .onInit
  Call Prepare
  ; Only the uninstaller lives here; the plugin goes where Resolve looks for it.
  StrCpy $INSTDIR "$PROGRAMFILES64\ClipDock"
FunctionEnd

Function un.onInit
  Call un.Prepare
FunctionEnd

Function CheckBeforeInstall
  Push check
  Call RunSetup
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$Message"
    Abort
  ${EndIf}
FunctionEnd

Section "ClipDock"
  SetOutPath "$PLUGINSDIR\com.clipdock.app"
  File /r "${DIST}/*"
  SetOutPath "$PLUGINSDIR"
  Push install
  Call RunSetup
  ${If} $0 != 0
    DetailPrint "$Message"
    MessageBox MB_OK|MB_ICONSTOP "$Message" /SD IDOK
    SetErrorLevel 1
    Abort "ClipDock was not installed."
  ${EndIf}

  SetOutPath "$INSTDIR"
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION "ClipDock is installed, but the uninstaller could not be written, so ClipDock does not appear in Installed apps. Run this setup again to add it." /SD IDOK
  ${Else}
    WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "ClipDock"
    WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\Uninstall.exe"
    WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "ClipDock"
    WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1
  ${EndIf}

  Push tools
  Call RunSetup
  StrCpy $Commands $Message
  ReadEnvStr $1 USERNAME
  ${If} $Commands == ""
    StrCpy $Message "All helper tools are present for the Windows account $1."
  ${Else}
    StrCpy $Message "Helper tools are missing for the Windows account $1. Run these lines in PowerShell. gallery-dl needs Python 3 (python.org). Node.js 22 or newer can replace Deno."
  ${EndIf}
SectionEnd

; The commands sit in a box, so the user can select and copy them.
Function ShowCommands
  ${If} $Commands != ""
    ${NSD_CreateMLText} 120u 130u 200u 56u "$Commands"
    Pop $0
    SendMessage $0 ${EM_SETREADONLY} 1 0
    ; The text of the page covers this place, so put the box in front of it.
    System::Call 'user32::SetWindowPos(p $0, p 0, i 0, i 0, i 0, i 0, i 3)'
  ${EndIf}
FunctionEnd

Section "Uninstall"
  Push uninstall
  Call un.RunSetup
  ${If} $0 != 0
    DetailPrint "$Message"
    MessageBox MB_OK|MB_ICONSTOP "$Message" /SD IDOK
    SetErrorLevel 1
    Abort "ClipDock was not removed."
  ${EndIf}
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
