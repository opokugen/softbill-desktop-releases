$ErrorActionPreference='Stop'
New-Item -ItemType Directory -Force work | Out-Null
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /optimize /platform:x64 /out:work/SoftBillUpdate.exe windows/Handoff.cs windows/Identities.cs
if ($LASTEXITCODE -ne 0) {throw 'Could not build the SoftBill update helper'}
