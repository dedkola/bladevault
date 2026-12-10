!macro customInit
  # Releases through 0.2.30 allowed Next's image optimizer to write beneath
  # the installed app. Some generated paths exceed MAX_PATH, which makes the
  # old NSIS uninstaller abort its atomic rename with exit code 2. Use cmd's
  # extended-length path support to remove only this disposable legacy cache
  # before electron-builder invokes the old uninstaller.
  !define LEGACY_NEXT_CACHE "resources\app.asar.unpacked\.next\standalone\.next\cache"

  IfFileExists "$INSTDIR\${LEGACY_NEXT_CACHE}\*" 0 legacy_cache_cleanup_done
    DetailPrint "Removing legacy BladeVault runtime cache..."
    nsExec::ExecToLog '"$SYSDIR\cmd.exe" /D /C rd /S /Q "\\?\$INSTDIR\${LEGACY_NEXT_CACHE}"'
    Pop $0
    ${If} $0 != 0
      DetailPrint "Legacy runtime cache cleanup returned exit code $0."
    ${EndIf}

  legacy_cache_cleanup_done:
  !undef LEGACY_NEXT_CACHE

  # The in-app updater runs this installer with /S, so the app would vanish
  # for a minute or more with nothing on screen, and users opened BladeVault
  # again while its files were half copied. Updates show the progress window
  # instead: no wizard pages (customInstallMode, skipPageIfUpdated), update
  # wording (customPageAfterChangeDir), and the window closes by itself
  # (customFinishPage). Deciding here, in the new version's installer, also
  # covers updates started by older versions, which always ask for /S.
  # Per-machine installs stay silent: they elevate through a separate path.
  ${if} ${isUpdated}
  ${andIf} $installMode == "CurrentUser"
  ${andIfNot} ${UAC_IsInnerInstance}
    SetSilent normal
  ${endIf}
!macroend

# While an update replaces the files, this marker in BladeVault's user-data
# folder (%APPDATA%\bladevault) makes a BladeVault opened meanwhile say so
# and quit instead of starting on half-copied files (electron/update-guard.cjs).
# It holds the version being installed.
!define BLADEVAULT_UPDATE_MARKER "$APPDATA\${APP_PACKAGE_NAME}\update-installing.txt"

!macro writeUpdateMarker
  # Only where BladeVault already keeps its data: creating the folder would
  # make a fresh install look like an update to the "What's new" check.
  ${if} $installMode == "CurrentUser"
  ${andIf} ${FileExists} "$APPDATA\${APP_PACKAGE_NAME}\*.*"
    Push $0
    ClearErrors
    FileOpen $0 "${BLADEVAULT_UPDATE_MARKER}" w
    ${ifNot} ${Errors}
      FileWrite $0 "${VERSION}"
      FileClose $0
    ${endIf}
    Pop $0
  ${endIf}
!macroend

# Skips the "who should this be installed for" page on updates and keeps the
# existing per-user install, as the silent update did.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${if} ${isUpdated}
    ${andIf} $installMode == "CurrentUser"
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  !endif
!macroend

# Inserted just before the progress page: on updates, its header says what
# is happening and asks the user not to open BladeVault until it is done.
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW bladevaultInstFilesShow

  Function bladevaultInstFilesShow
    ${if} ${isUpdated}
      ${if} ${isForceRun}
        !insertmacro MUI_HEADER_TEXT "Updating ${PRODUCT_NAME} to ${VERSION}" "Please don't open ${PRODUCT_NAME} until this window closes. It will reopen by itself."
      ${else}
        !insertmacro MUI_HEADER_TEXT "Installing the ${PRODUCT_NAME} ${VERSION} update" "Please wait until this window closes before opening ${PRODUCT_NAME} again."
      ${endIf}
    ${endIf}
  FunctionEnd
!macroend

# electron-builder's finish page (assistedInstaller.nsh), plus: updates skip
# it, so the window closes by itself when the files are in place. The Update
# button passes --force-run and BladeVault reopens; an update installed when
# BladeVault was closed does not reopen it.
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function bladevaultFinishPagePre
    ${if} ${isUpdated}
      ${if} ${isForceRun}
        # Otherwise the app window opens behind this one.
        HideWindow
        Call StartApp
      ${endIf}
      Abort
    ${endIf}
  FunctionEnd

  !ifndef HIDE_RUN_AFTER_FINISH
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !endif
  !define MUI_PAGE_CUSTOMFUNCTION_PRE bladevaultFinishPagePre
  !insertmacro MUI_PAGE_FINISH
!macroend

# Runs after the new files, registry entries and shortcuts are in place, and
# before the installer reopens BladeVault.
!macro customInstall
  Delete "${BLADEVAULT_UPDATE_MARKER}"
!macroend

# Defining customCheckAppRunning makes electron-builder's
# allowOnlyOneInstallerInstance.nsh skip these two lines, which its own
# running-app check needs.
!include "getProcessInfo.nsh"
Var pid

# Upgrading, the old uninstaller moves every installed file into
# %TEMP%\nsXXXXX.tmp\old-install\ and stops with exit code 2 if one can't be
# moved. That folder is longer than the one the files were unpacked through,
# so 2.6.4-2.6.6, whose vendored Sentry packages were nested several levels
# deep, have files that installed but are too long to move: the installer
# then reports "BladeVault cannot be closed" and "Failed to uninstall old
# application files: 2". The new version replaces the whole embedded server
# anyway, so the old one is removed through cmd's extended-length paths
# before the old uninstaller runs, whichever of its files are too long.
!macro removeOldServerFiles DIR
  !define OLD_SERVER_FILES "resources\app.asar.unpacked\.next\standalone"
  ${If} "${DIR}" != ""
  ${AndIf} ${FileExists} "${DIR}\${OLD_SERVER_FILES}\*"
    DetailPrint "Removing the previous version's server files..."
    nsExec::ExecToLog '"$SYSDIR\cmd.exe" /D /C rd /S /Q "\\?\${DIR}\${OLD_SERVER_FILES}"'
    Pop $0
    ${If} $0 != 0
      DetailPrint "Removing the previous version's server files returned exit code $0."
    ${EndIf}
  ${EndIf}
  !undef OLD_SERVER_FILES
!macroend

# Runs in the install section after the user chose Install (and in silent
# auto-updates), before the old uninstaller, unlike customInit, which runs
# when the installer opens: cancelling there must leave the old app working.
# Per-machine upgrades run the old uninstaller from the elevated inner
# instance, which skips this check, so they are not covered.
!macro customCheckAppRunning
  !ifndef BUILD_UNINSTALLER
    ${if} ${isUpdated}
      # The template hides all step text in a visible install; on updates,
      # show the current step under the progress bar so it visibly moves on.
      SetDetailsPrint textonly
    ${endIf}
  !endif

  # electron-builder's default check: the app's files must not be in use.
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING

  !ifndef BUILD_UNINSTALLER
    # Only once BladeVault is closed: cancelling the check above quits the
    # installer, and the old version must then still open.
    ${if} ${isUpdated}
      !insertmacro writeUpdateMarker
    ${endIf}

    Push $0
    Push $1
    !insertmacro removeOldServerFiles "$INSTDIR"
    # The old uninstaller runs in the folder the previous version was
    # installed to, which differs when the user picked another one.
    ReadRegStr $1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $1 != $INSTDIR
      !insertmacro removeOldServerFiles "$1"
    ${EndIf}
    Pop $1
    Pop $0
  !endif
!macroend
