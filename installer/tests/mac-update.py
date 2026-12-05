"""Exercise the public migration package and helper using the actual previous release."""
import hashlib
import os
import plistlib
import shutil
import subprocess as sp
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

version=Path("version.txt").read_text().strip()
root=Path(tempfile.mkdtemp(prefix="softbill-update-native-"))
old=root/"old.zip"
urllib.request.urlretrieve("https://github.com/opokugen/softbill-desktop-releases/releases/download/v1.2.1/SoftBill-1.2.1-Mac-Apple-Silicon.zip",old)
def digest(file):
    with file.open("rb") as stream:return hashlib.file_digest(stream,"sha256").hexdigest()
assert digest(old)=="dadae75a2a504314031a031ade631bb0d9485737bf1fd12cdd437c25b62427e6"
def run(*cmd):sp.run([str(x) for x in cmd],check=True)
home=Path.home()
target=home/"Applications/SoftBill.app"
system=Path("/Applications/SoftBill.app")
# This runs only on a clean, dedicated CI VM. The preceding guided-setup test installed this release.
assert os.environ.get("GITHUB_ACTIONS")=="true"
for installed in (target,system):
    if installed.exists():
        assert plistlib.loads((installed/"Contents/Info.plist").read_bytes())["CFBundleIdentifier"]=="com.softbillbooks.desktop"
        run("sudo","/bin/rm","-rf",installed)
target.parent.mkdir(exist_ok=True)
def install_old():
    run("ditto","-x","-k",old,target.parent)
def ver(app):
    return plistlib.loads((app/"Contents/Info.plist").read_bytes())["CFBundleShortVersionString"]
# Only exact, verified historical bundles qualify for optional duplicate cleanup.
run("ditto","-x","-k",old,root)
duplicate=root/"SoftBill 2.app"
(root/"SoftBill.app").rename(duplicate)
run("node","-e","require('./work/app/previous-copies.cjs').verified(process.argv[1]).then(ok=>{if(!ok)process.exit(1)})",duplicate)
shutil.rmtree(duplicate)
install_old()
profile=home/"Library/Application Support/SoftBill"
profile.mkdir(parents=True,exist_ok=True)
marker=profile/"update-qa-saved-work.txt"
marker.write_text("synthetic saved work")
zipname=Path("out")/f"SoftBill-{version}-Mac-Apple-Silicon.zip"
with zipfile.ZipFile(zipname) as z:
    assert z.namelist()==["Install SoftBill.pkg"]
    z.extractall(root)
run("installer","-pkg",root/"Install SoftBill.pkg","-target","CurrentUserHomeDirectory")
assert ver(target)==version and not system.exists()
assert marker.read_text()=="synthetic saved work"
run("installer","-pkg",root/"Install SoftBill.pkg","-target","CurrentUserHomeDirectory")
assert list(target.parent.glob("SoftBill*.app"))==[target]
print("Previous Mac release migrated twice through the customer package with one icon.",flush=True)
shutil.rmtree(target)
install_old()
pkg=(Path("out")/f"SoftBill-{version}-Mac-Update.zip").resolve()
helper=Path("work/SoftBillUpdate").resolve()
result=root/"result.txt"
def apply(mode,hashvalue):
    parent=sp.Popen(["/bin/sleep","100"])
    try:
        proc=sp.Popen([str(helper),str(parent.pid),str(pkg),hashvalue,version,str(target),mode,str(result)],stdout=sp.PIPE,text=True)
        banner=proc.stdout.readline().strip()
        assert ver(target)=="1.2.1"
        parent.terminate();parent.wait()
        code=proc.wait(timeout=120)
        return banner,code
    finally:
        if parent.poll() is None:parent.kill();parent.wait()
banner,code=apply("quit","0"*64)
assert banner!="READY" and code!=0 and ver(target)=="1.2.1"
banner,code=apply("quit",digest(pkg)); assert (banner,code)==("READY",0),(banner,code)
assert ver(target)==version and marker.read_text()=="synthetic saved work"
assert list(target.parent.glob("SoftBill*.app"))==[target]
ps=sp.check_output(["ps","-axo","command"],text=True)
assert str(target/"Contents/MacOS/SoftBill") not in ps
shutil.rmtree(target);install_old()
banner,code=apply("restart",digest(pkg)); assert (banner,code)==("READY",0),(banner,code)
for _ in range(90):
    ps=sp.check_output(["ps","-axo","command"],text=True)
    if str(target/"Contents/MacOS/SoftBill") in ps:break
    time.sleep(.5)
else:raise RuntimeError("SoftBill did not relaunch from the same path")
assert ver(target)==version and marker.read_text()=="synthetic saved work"
assert len(list(target.parent.glob("SoftBill*.app")))==1
print("Verified integrity refusal, on-quit installation, restart, workspace retention, and identical app path.",flush=True)
