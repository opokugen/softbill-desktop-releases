$ErrorActionPreference='Stop'
$version=(Get-Content version.txt -Raw).Trim()
python windows/make_msi.py
if ($LASTEXITCODE -ne 0) {throw 'Could not generate installer'}
$bin=Join-Path ${env:ProgramFiles(x86)} 'WiX Toolset v3.14\bin'
if (!(Test-Path "$bin\candle.exe")) {$bin=(Get-ChildItem "${env:ProgramFiles(x86)}\WiX Toolset v3*\bin\candle.exe" | Select-Object -First 1).DirectoryName}
$out=New-Item -ItemType Directory -Force out
& "$bin\candle.exe" -nologo -arch x64 -out work/setup.wixobj work/setup.wxs
if ($LASTEXITCODE -ne 0) {throw 'WiX compiler failed'}
$msi=Join-Path $out "SoftBill-$version-Windows-x64.msi"
& "$bin\light.exe" -nologo -sval -ext WixUIExtension -ext WixUtilExtension -cultures:en-us -out $msi work/setup.wixobj
if ($LASTEXITCODE -ne 0) {throw 'WiX linker failed'}
$hash=(Get-FileHash $msi -Algorithm SHA256).Hash
Set-Content -Encoding ASCII work/Payload.cs "internal static class Payload { public const string Hash = `"$hash`"; }"
$exe=Join-Path $out "SoftBill-$version-Windows-x64-Setup.exe"
$source=(Resolve-Path 'windows/Bootstrap.cs').Path
$handoff=(Resolve-Path 'windows/Handoff.cs').Path
$identities=(Resolve-Path 'windows/Identities.cs').Path
$payload=(Resolve-Path 'work/Payload.cs').Path
$icon=(Resolve-Path 'windows/SoftBill.ico').Path
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /main:Bootstrap /optimize /platform:x64 "/win32icon:$icon" /r:System.Windows.Forms.dll /r:System.Drawing.dll "/out:$exe" "/res:$msi,SoftBillSetup" $source $payload $handoff $identities
if ($LASTEXITCODE -ne 0) {throw 'Bootstrap compiler failed'}
