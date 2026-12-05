"""Exercise registered MSI upgrades, the bridge from 1.2.1, and both helper exit modes on Windows."""
import hashlib
import os
import subprocess as sp
import tempfile
import time
import urllib.request
from pathlib import Path
assert os.environ.get("GITHUB_ACTIONS")=="true"
version=Path("version.txt").read_text().strip()
folder=Path(tempfile.mkdtemp(prefix="SoftBillUpdateQA"))
old=folder/"previous.msi"
urllib.request.urlretrieve("https://github.com/opokugen/softbill-desktop-releases/releases/download/v1.2.1/SoftBill-1.2.1-Windows-x64.msi",old)
def digest(file):
    with file.open("rb") as stream:return hashlib.file_digest(stream,"sha256").hexdigest()
assert digest(old)=="b6598913aaaa1d3a5c2526ddc920b9161427c1e7750d2705c45e6b688f2aed2c"
new=next(Path("out").resolve().glob("*.msi")); wrapper=next(new.parent.glob("*-Setup.exe"))
exe=Path(os.environ["LOCALAPPDATA"])/"SoftBill Desktop"/"SoftBill.exe"
shortcut=Path(os.environ["APPDATA"])/"Microsoft/Windows/Start Menu/Programs/SoftBill Desktop.lnk"
def run(*args):sp.run(list(map(str,args)),check=True)
def switchback():
    sp.run(["taskkill","/F","/T","/IM","SoftBill.exe"],stdout=sp.DEVNULL,stderr=sp.DEVNULL)
    run("msiexec","/x",new,"/qn","/norestart")
    run("msiexec","/i",old,"/qn","/norestart","SOFTBILL_TERMS_ACCEPTED=1")
    assert exe.is_file() and shortcut.is_file()
def ver():
    return sp.check_output(["powershell","-NoProfile","-Command","(Get-Item -LiteralPath '"+str(exe)+"').VersionInfo.ProductVersion"],text=True).strip()
def check_open(expect):
    for _ in range(40):
        running="SoftBill.exe" in sp.check_output(["tasklist","/fi","imagename eq SoftBill.exe"],text=True)
        if running==expect:return
        time.sleep(.5)
    raise RuntimeError("Unexpected relaunch state.")
saved=Path(os.environ["APPDATA"])/"SoftBill"/"update-qa-saved-work.txt"
saved.parent.mkdir(exist_ok=True); saved.write_text("synthetic saved work")
switchback(); run(wrapper); check_open(True)
assert ver().startswith(version) and saved.exists()
print("Verified 1.2.1 EXE bridge reopened the existing installation.",flush=True)
def apply(mode,expected):
    parent=sp.Popen(["powershell","-NoProfile","-Command","Start-Sleep -Seconds 150"])
    helper=Path("work/SoftBillUpdate.exe").resolve()
    try:
        proc=sp.Popen([str(helper),str(parent.pid),str(new),expected,version,str(exe),mode,str(folder/"result.txt")],stdout=sp.PIPE,text=True)
        banner=proc.stdout.readline().strip()
        assert ver().startswith("1.2.1")
        parent.terminate();parent.wait()
        return banner,proc.wait(timeout=180)
    finally:
        if parent.poll() is None:parent.kill();parent.wait()
switchback()
assert apply("quit","0"*64)[1]!=0 and ver().startswith("1.2.1")
assert apply("quit",digest(new))==("READY",0)
assert ver().startswith(version) and shortcut.is_file() and saved.read_text()=="synthetic saved work"
check_open(False)
switchback()
assert apply("restart",digest(new))==("READY",0)
assert ver().startswith(version) and saved.exists()
check_open(True)
assert list(shortcut.parent.glob("SoftBill*.lnk"))==[shortcut]
print("Verified MSI product replacement, rejected corruption, Later, restart and a single Start shortcut.",flush=True)
