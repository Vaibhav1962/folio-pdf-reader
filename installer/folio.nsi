Unicode true
ManifestDPIAware true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APP "Folio"
!define VERSION "1.0.0"
!ifndef SRC
  !define SRC "..\dist\Folio-win32-x64"
!endif
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Folio"

Name "${APP}"
OutFile "..\dist\Folio-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Folio"
InstallDirRegKey HKCU "Software\Folio" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Folio PDF reader"
VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "Folio"
VIAddVersionKey "FileDescription" "Folio PDF reader setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Folio PDF reader"

!define MUI_ICON "..\build\icon.ico"
!define MUI_UNICON "..\build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Folio"
!define MUI_WELCOMEPAGE_TEXT "Folio is a full-screen PDF reader with tabs, themes, search, highlights and notes.$\r$\n$\r$\nIt installs just for you, so it doesn't need administrator rights. Your PDFs stay on this computer."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Folio.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Folio now"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Folio" SecMain
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  File "..\build\pdfdoc.ico"
  WriteUninstaller "$INSTDIR\Uninstall Folio.exe"

  CreateShortcut "$SMPROGRAMS\Folio.lnk" "$INSTDIR\Folio.exe" "" "$INSTDIR\Folio.exe" 0
  CreateShortcut "$DESKTOP\Folio.lnk" "$INSTDIR\Folio.exe" "" "$INSTDIR\Folio.exe" 0

  ; Open with Folio for .pdf files (per user, no admin needed)
  WriteRegStr HKCU "Software\Classes\Folio.PDF" "" "PDF document"
  WriteRegStr HKCU "Software\Classes\Folio.PDF\DefaultIcon" "" "$INSTDIR\pdfdoc.ico"
  WriteRegStr HKCU "Software\Classes\Folio.PDF\shell" "" "open"
  WriteRegStr HKCU "Software\Classes\Folio.PDF\shell\open" "FriendlyAppName" "Folio"
  WriteRegStr HKCU "Software\Classes\Folio.PDF\shell\open\command" "" '"$INSTDIR\Folio.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\.pdf\OpenWithProgids" "Folio.PDF" ""
  WriteRegStr HKCU "Software\Classes\Applications\Folio.exe" "FriendlyAppName" "Folio"
  WriteRegStr HKCU "Software\Classes\Applications\Folio.exe\DefaultIcon" "" "$INSTDIR\Folio.exe,0"
  WriteRegStr HKCU "Software\Classes\Applications\Folio.exe\shell\open\command" "" '"$INSTDIR\Folio.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\Folio.exe\SupportedTypes" ".pdf" ""
  WriteRegStr HKCU "Software\Folio" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Folio\Capabilities" "ApplicationName" "Folio"
  WriteRegStr HKCU "Software\Folio\Capabilities" "ApplicationDescription" "Full-screen PDF reader with tabs"
  WriteRegStr HKCU "Software\Folio\Capabilities\FileAssociations" ".pdf" "Folio.PDF"
  WriteRegStr HKCU "Software\RegisteredApplications" "Folio" "Software\Folio\Capabilities"

  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "Folio"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Folio"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\Folio.exe,0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall Folio.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Folio.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" $0

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Folio.lnk"
  Delete "$DESKTOP\Folio.lnk"
  DeleteRegKey HKCU "Software\Classes\Folio.PDF"
  DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "Folio.PDF"
  DeleteRegKey HKCU "Software\Classes\Applications\Folio.exe"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Folio"
  DeleteRegKey HKCU "Software\Folio"
  DeleteRegKey HKCU "${UNINST_KEY}"
  RMDir /r "$INSTDIR"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
