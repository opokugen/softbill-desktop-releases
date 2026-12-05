"""Build a per-user, major-upgrade-compatible, full-UI Windows Installer source."""
from hashlib import sha256
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5
from xml.etree import ElementTree as ET

def identifier(key):
    return "x" + sha256(key.encode()).hexdigest()[:28]

def guid(key):
    return str(uuid5(NAMESPACE_URL, "https://downloads.softbillbooks.com/windows/msi/" + key))

def elem(parent, tag, **attrs):
    return ET.SubElement(parent, tag, attrs)

def rtf(text):
    pieces = [r"{\rtf1\ansi\deff0{\fonttbl{\f0 Segoe UI;}}\viewkind4\uc1\pard\f0\fs20 "]
    for line in text.splitlines():
        for char in line:
            if char in "\\{}":
                pieces.append("\\" + char)
            elif ord(char) > 127:
                raw = char.encode("utf-16-le")
                for pos in range(0, len(raw), 2):
                    pieces.append("\\u%d?" % int.from_bytes(raw[pos:pos+2], "little", signed=True))
            else:
                pieces.append(char)
        pieces.append(r"\par " + "\n")
    return "".join(pieces) + "}"

version = Path("version.txt").read_text().strip()
terms_hash = sha256(Path("terms.txt").read_bytes().replace(b"\r\n", b"\n")).hexdigest()
out = Path("work")
out.mkdir(exist_ok=True)
source = Path("stage/SoftBill-win32-x64")
if not (source/"SoftBill.exe").is_file():
    raise SystemExit("Missing staged SoftBill executable.")
(out/"terms.rtf").write_text(rtf(Path("terms.txt").read_text(encoding="utf-8")), encoding="ascii")
doc = ET.Element("Wix", xmlns="http://schemas.microsoft.com/wix/2006/wi")
p = elem(doc, "Product", Id=guid(version), Name="SoftBill Desktop", Language="1033", Version=version, Manufacturer="Softbillbooks.com", UpgradeCode=guid("product"))
elem(p,"Package",InstallerVersion="500",Compressed="yes",InstallScope="perUser")
elem(p,"MajorUpgrade",Schedule="afterInstallInitialize",DowngradeErrorMessage="A newer version of SoftBill Desktop is already installed.")
elem(p,"Media",Id="1",Cabinet="SoftBill.cab",EmbedCab="yes",CompressionLevel="mszip")
root=elem(p,"Directory",Id="TARGETDIR",Name="SourceDir")
appdir=elem(elem(root,"Directory",Id="LocalAppDataFolder"),"Directory",Id="INSTALLFOLDER",Name="SoftBill Desktop")
menu=elem(root,"Directory",Id="ProgramMenuFolder")
feature=elem(p,"Feature",Id="Desktop",Title="SoftBill Desktop",Level="1")
def component(parent,key):
    item=elem(parent,"Component",Id=identifier("cmp"+key),Guid=guid(key),Win64="yes")
    elem(feature,"ComponentRef",Id=item.get("Id"))
    return item
def walk(directory,parent):
    for child in sorted(directory.iterdir()):
        key=child.relative_to(source).as_posix()
        if child.is_dir():
            walk(child,elem(parent,"Directory",Id=identifier(key),Name=child.name))
        else:
            elem(component(parent,key),"File",Id=identifier(key),Source=str(child.resolve()),Name=child.name,KeyPath="yes")
walk(source,appdir)
shortcut=component(menu,"start-menu")
elem(shortcut,"Shortcut",Id="SoftBillStartShortcut",Name="SoftBill Desktop",Target="[INSTALLFOLDER]SoftBill.exe",WorkingDirectory="INSTALLFOLDER")
elem(shortcut,"RegistryValue",Root="HKCU",Key=r"Software\Softbillbooks\DesktopMSI",Name="Installed",Type="integer",Value="1",KeyPath="yes")
elem(shortcut,"RegistryValue",Root="HKCU",Key=r"Software\Softbillbooks\DesktopMSI",Name="TermsHash",Type="string",Value=terms_hash)
receipt=elem(p,"Property",Id="PREVIOUS_TERMS",Secure="yes")
elem(receipt,"RegistrySearch",Id="PreviousTermsSearch",Root="HKCU",Key=r"Software\Softbillbooks\DesktopMSI",Name="TermsHash",Type="raw",Win64="yes")
# 1.2.1 gated the original install on this exact terms document.
original_terms = "b1bc6a7cfe3f873bb7fa44becdf90b17b4e648a1b08dab0f15b4eae8031b7207"
previous_acceptance = 'WIX_UPGRADE_DETECTED AND PREVIOUS_TERMS = "'+terms_hash+'"'
if terms_hash == original_terms:
    previous_acceptance += ' OR WIX_UPGRADE_DETECTED ~= "{'+guid("1.2.1").upper()+'}"'
elem(p,"Icon",Id="SoftBillIcon",SourceFile=str(Path("windows/SoftBill.ico").resolve()))
for key,value in {"ARPPRODUCTICON":"SoftBillIcon","ARPURLINFOABOUT":"https://www.softbillbooks.com","WIXUI_INSTALLDIR":"INSTALLFOLDER","WIXUI_EXITDIALOGOPTIONALCHECKBOXTEXT":"Open SoftBill Desktop","WIXUI_EXITDIALOGOPTIONALCHECKBOX":"1","WIXUI_EXITDIALOGOPTIONALTEXT":"You can also open SoftBill Desktop from the Windows Start menu.","WixShellExecTarget":"[#"+identifier("SoftBill.exe")+"]"}.items():
    elem(p,"Property",Id=key,Value=value)
elem(p,"Property",Id="SOFTBILL_TERMS_ACCEPTED",Secure="yes")
elem(p,"WixVariable",Id="WixUILicenseRtf",Value=str((out/"terms.rtf").resolve()))
elem(p,"UIRef",Id="WixUI_InstallDir")
ui=elem(p,"UI")
elem(ui,"Publish",Dialog="ExitDialog",Control="Finish",Event="DoAction",Value="OpenSoftBillAfterInstall",Order="1").text='WIXUI_EXITDIALOGOPTIONALCHECKBOX = 1 AND NOT Installed'
elem(p,"CustomAction",Id="OpenSoftBillAfterInstall",BinaryKey="WixCA",DllEntry="WixShellExec",Impersonate="yes")
elem(p,"SetProperty",Id="SOFTBILL_TERMS_ACCEPTED",Value="1",Before="ExecuteAction",Sequence="ui").text='LicenseAccepted = "1"'
elem(p,"CustomAction",Id="RequireTerms",Error="Read and accept the SoftBill Terms and Conditions in the setup wizard to install SoftBill Desktop.")
seq=elem(p,"InstallExecuteSequence")
elem(seq,"Custom",Action="RequireTerms",Before="InstallInitialize").text='NOT Installed AND NOT REMOVE AND NOT (SOFTBILL_TERMS_ACCEPTED = "1") AND NOT ('+previous_acceptance+')'
ET.ElementTree(doc).write(out/"setup.wxs",encoding="utf-8",xml_declaration=True)
