; Hooks into Tauri's NSIS installer (tauri.conf.json: bundle > windows > nsis > installerHooks).

; "Delete the application data", ticked in the uninstaller, sends the app's folders to the
; recycle bin instead of erasing them: they hold the player's chronicles, notes and tasks.
; If anything is left after that, nothing is erased for good.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    SetShellVarContext current
    !insertmacro RecycleFolder "$APPDATA\${BUNDLEID}"
    !insertmacro RecycleFolder "$LOCALAPPDATA\${BUNDLEID}"
    ${If} ${FileExists} "$APPDATA\${BUNDLEID}\*.*"
    ${OrIf} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\*.*"
      StrCpy $DeleteAppDataCheckboxState 0
    ${EndIf}
  ${EndIf}
!macroend

; SHFileOperationW with the flags the app itself uses for the recycle bin (lib.rs): no
; confirmation nor progress, but a warning before erasing what the bin cannot take
; (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT | FOF_WANTNUKEWARNING).
; The installer is a 32-bit program: SHFILEOPSTRUCTW is then packed on one byte.
!if ${NSIS_PTR_SIZE} != 4
  !error "RecycleFolder builds the 32-bit SHFILEOPSTRUCTW: write the 64-bit layout first"
!endif
!macro RecycleFolder FOLDER
  ${If} ${FileExists} "${FOLDER}\*.*"
    Push $0
    Push $1
    Push $2
    ; pFrom: the path, its null, then one more null.
    StrLen $2 "${FOLDER}"
    IntOp $2 $2 + 1
    System::Call '*(&w$2 "${FOLDER}", &w1 "")p.r0'
    System::Call '*(p $HWNDPARENT, i 3, p r0, p 0, &i2 0x4454, i 0, p 0, p 0)p.r1'
    System::Call 'shell32::SHFileOperationW(p r1)i'
    System::Free $1
    System::Free $0
    Pop $2
    Pop $1
    Pop $0
  ${EndIf}
!macroend
