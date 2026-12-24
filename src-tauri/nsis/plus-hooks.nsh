; hooks.nsh for ebb+, which can be installed beside ebb. Windows files both apps
; under the same .ebb key, so uninstalling this one must leave there what ebb
; needs. `Software\Classes\ebb flow` is what ebb's installer makes and its
; uninstaller removes, so it says whether ebb is here.

; The same as ebb's. See hooks.nsh for what the two values do.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\.ebb" "PerceivedType" "text"
  WriteRegStr SHCTX "Software\Classes\.ebb" "Content Type" "application/json"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ReadRegStr $R1 SHCTX "Software\Classes\ebb flow" ""
  ${If} $R1 == ""
    DeleteRegValue SHCTX "Software\Classes\.ebb" "PerceivedType"
    DeleteRegValue SHCTX "Software\Classes\.ebb" "Content Type"
  ${EndIf}
!macroend

; The uninstaller has just put back whatever opened .ebb files when ebb+ was last
; installed. After an update of ebb+ that is ebb+ itself, now gone, and if ebb was
; installed second it is nothing at all. Any other app is left as it is.
!macro NSIS_HOOK_POSTUNINSTALL
  ReadRegStr $R1 SHCTX "Software\Classes\ebb flow" ""
  ReadRegStr $R2 SHCTX "Software\Classes\.ebb" ""
  ${If} $R1 != ""
    ${If} $R2 == ""
    ${OrIf} $R2 == "ebb+ flow"
      WriteRegStr SHCTX "Software\Classes\.ebb" "" "ebb flow"
    ${EndIf}
  ${EndIf}
!macroend
