; Remove the per-site Start-menu shortcuts WebDock created, but only on a real
; uninstall: an update also runs the old uninstaller, and must keep them.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$APPDATA\Microsoft\Windows\Start Menu\Programs\WebDock"
  ${endIf}
!macroend
