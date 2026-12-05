"""Create an update payload and a fixed-name Installer package for older SoftBill apps."""
import os
import plistlib
import shutil
import subprocess
import zipfile
from pathlib import Path

def run(*args):
    subprocess.run([str(x) for x in args],check=True)

version=Path("version.txt").read_text().strip()
app=Path("stage/SoftBill-darwin-arm64/SoftBill.app").resolve()
work=Path("work/pkg").resolve()
out=Path("out").resolve()
work.mkdir(parents=True,exist_ok=True)
out.mkdir(exist_ok=True)
run("codesign","--force","--deep","--sign","-",app)
run("codesign","--verify","--strict","--deep",app)
run("ditto","-c","-k","--sequesterRsrc","--keepParent",app,out/f"SoftBill-{version}-Mac-Update.zip")
root=work/"root"; root.mkdir(exist_ok=True)
run("ditto",app,root/"SoftBill.app")
plist=work/"components.plist"
run("pkgbuild","--analyze","--root",root,plist)
profiles=plistlib.loads(plist.read_bytes())
for item in profiles:
    item["BundleIsRelocatable"]=False
    item["BundleOverwriteAction"]="upgrade"
    item["BundleIsVersionChecked"]=True
plist.write_bytes(plistlib.dumps(profiles))
identifier="com.softbillbooks.desktop.pkg"
component=work/"SoftBillComponent.pkg"
run("pkgbuild","--root",root,"--component-plist",plist,"--identifier",identifier,"--version",version,"--install-location","/Applications",component)
# The first install goes in the user's Applications folder, unless there is already a system installation.
# The component's relative destination is Applications/SoftBill.app in either domain.
(work/"distribution.xml").write_text(f'''<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
<title>SoftBill Desktop</title>
<options customize="never" hostArchitectures="arm64"/>
<domains enable_anywhere="false" enable_localSystem="system.files.fileExistsAtPath('/Applications/SoftBill.app')" enable_currentUserHome="!system.files.fileExistsAtPath('/Applications/SoftBill.app')"/>
<installation-check><allowed-os-versions><os-version min="13.0"/></allowed-os-versions></installation-check>
<choices-outline><line choice="softbill"/></choices-outline>
<choice id="softbill" visible="false"><pkg-ref id="{identifier}"/></choice>
<pkg-ref id="{identifier}" version="{version}">SoftBillComponent.pkg</pkg-ref>
<pkg-ref id="{identifier}"><must-close><app id="com.softbillbooks.desktop"/></must-close></pkg-ref>
</installer-gui-script>''')
package=work/"Install SoftBill.pkg"
run("productbuild","--distribution",work/"distribution.xml","--package-path",work,package)
with zipfile.ZipFile(out/f"SoftBill-{version}-Mac-Apple-Silicon.zip","w",allowZip64=True) as archive:
    archive.write(package,package.name)
