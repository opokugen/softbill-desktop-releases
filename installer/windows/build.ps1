$ErrorActionPreference='Stop'
python windows/make_msi.py
if ($LASTEXITCODE -ne 0) {throw 'Could not generate installer'}
$bin=Join-Path ${env:ProgramFiles(x86)} 'WiX Toolset v3.14\bin'
if (!(Test-Path "$bin\candle.exe")) {$bin=(Get-ChildItem "${env:ProgramFiles(x86)}\WiX Toolset v3*\bin\candle.exe" | Select-Object -First 1).DirectoryName}
$out=New-Item -ItemType Directory -Force out
& "$bin\candle.exe" -nologo -arch x64 -out work/setup.wixobj work/setup.wxs
if ($LASTEXITCODE -ne 0) {throw 'WiX compiler failed'}
$msi=Join-Path $out 'SoftBill-1.2.1-Windows-x64.msi'
& "$bin\light.exe" -nologo -sval -ext WixUIExtension -ext WixUtilExtension -cultures:en-us -out $msi work/setup.wixobj
if ($LASTEXITCODE -ne 0) {throw 'WiX linker failed'}
$hash=(Get-FileHash $msi -Algorithm SHA256).Hash
Set-Content -Encoding ASCII work/Payload.cs "internal static class Payload { public const string Hash = `"$hash`"; }"
$exe=Join-Path $out 'SoftBill-1.2.1-Windows-x64-Setup.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize /platform:x64 /win32icon:windows/SoftBill.ico /r:System.Windows.Forms.dll /r:System.Drawing.dll "/out:$exe" "/res:$msi,SoftBillSetup" windows/Bootstrap.cs work/Payload.cs
if ($LASTEXITCODE -ne 0) {throw 'Bootstrap compiler failed'}
