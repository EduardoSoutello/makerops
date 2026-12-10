!macro customInstall
  CreateDirectory "$INSTDIR\data"
  nsExec::ExecToLog 'icacls "$INSTDIR\data" /grant *S-1-5-32-545:(OI)(CI)M /T /C'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MakerOps LAN"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="MakerOps LAN" dir=in action=allow program="$INSTDIR\MakerOps.exe" enable=yes profile=private,public protocol=TCP'
!macroend
