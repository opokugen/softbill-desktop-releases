$ErrorActionPreference='Stop'
New-Item -ItemType Directory -Force work | Out-Null
$handoff=(Resolve-Path 'windows/Handoff.cs').Path
$identities=(Resolve-Path 'windows/Identities.cs').Path
$output=Join-Path (Resolve-Path work).Path 'SoftBillUpdate.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /optimize /platform:x64 "/out:$output" $handoff $identities
if ($LASTEXITCODE -ne 0) {throw 'Could not build the SoftBill update helper'}
