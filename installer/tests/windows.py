"""Drive both shipping Windows entry points on a clean Windows test machine."""
import hashlib
import os
import subprocess
import time
import urllib.request
from pathlib import Path
import win32con
import win32gui
import ctypes
from ctypes import wintypes
from PIL import ImageGrab

out=Path("out").resolve()
msi=next(out.glob("*.msi"))
wrapper=next(out.glob("*.exe"))
temp=Path(os.environ["RUNNER_TEMP"])
exe=Path(os.environ["LOCALAPPDATA"])/"SoftBill Desktop"/"SoftBill.exe"
shortcut=Path(os.environ["APPDATA"])/"Microsoft/Windows/Start Menu/Programs/SoftBill Desktop.lnk"
def wait(fn, seconds=60):
    until=time.monotonic()+seconds
    while time.monotonic()<until:
        try:
            found=fn()
            if found: return found
        except win32gui.error:
            pass
        time.sleep(.2)
    raise RuntimeError("Timed out waiting for "+str(fn)+"; visible setup controls: "+str(controls()))
def windows():
    results=[]
    win32gui.EnumWindows(lambda h,_:results.append(h),None)
    return [h for h in results if win32gui.IsWindowVisible(h)]
def controls():
    result=[]
    for handle in windows():
        if "softbill" not in win32gui.GetWindowText(handle).lower(): continue
        children=[]
        win32gui.EnumChildWindows(handle,lambda h,_:children.append(h),None)
        for child in children:
            if not win32gui.IsWindowVisible(child): continue
            label=win32gui.GetWindowText(child).replace("&","").strip().lower()
            if label: result.append((child,win32gui.GetClassName(child),label))
    return result
def button(label):
    return next((h for h,cls,txt in controls() if cls.lower()=="button" and (txt==label or txt.startswith(label+" "))),None)
def enabled(label):
    h=button(label)
    return h if h and win32gui.IsWindowEnabled(h) else None
def click(label):
    h=wait(lambda:enabled(label))
    win32gui.PostMessage(h,win32con.BM_CLICK,0,0)
    time.sleep(.45)
def capture_dialog(control,name):
    ancestor=ctypes.windll.user32.GetAncestor
    ancestor.argtypes=[wintypes.HWND,wintypes.UINT]
    ancestor.restype=wintypes.HWND
    img=ImageGrab.grab(window=ancestor(control,2))
    if len(set(img.resize((18,18)).getdata()))<12:
        raise RuntimeError("Setup illustration is blank")
    img.save(out/name)
def state(h):
    return win32gui.SendMessage(h,win32con.BM_GETCHECK,0,0)
def run(*args):
    return subprocess.run(list(map(str,args)),capture_output=True).returncode
def app_window():
    return next((h for h in windows() if win32gui.GetClassName(h)=="Chrome_WidgetWin_1" and win32gui.GetWindowText(h)=="SoftBill"),None)
def stop_app():
    if exe.exists():
        subprocess.run(["powershell","-NoProfile","-Command","Get-Process SoftBill -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $args[0]} | Stop-Process -Force",str(exe)],capture_output=True)
        # All processes named SoftBill on this dedicated CI VM came from this test.
        subprocess.run(["taskkill","/F","/T","/IM","SoftBill.exe"],capture_output=True)
        time.sleep(1)
def wizard(process):
    click("next")
    accept=wait(lambda:button("i accept"))
    assert state(accept)==0 and not enabled("next")
    capture_dialog(accept,"setup-windows-agreement.png")
    assert any("license" in s or "terms" in s for _,_,s in controls())
    click("i accept");wait(lambda:enabled("next"))
    click("i accept");wait(lambda:not enabled("next"))
    click("i accept");click("next")
    click("next");click("install")
    launch=wait(lambda:button("open softbill desktop"),160)
    capture_dialog(launch,"setup-windows-finish.png")
    assert state(launch)==1, "Finish must offer to open SoftBill by default."
    click("finish")
    assert process.wait(timeout=120) in (0,3010)
    wait(app_window,90)
    assert exe.is_file() and shortcut.is_file()
    print("Verified Welcome -> unchecked agreement -> location -> Install -> Finish -> visible SoftBill window and Start shortcut.",flush=True)
if exe.exists(): raise RuntimeError("Expected a clean test machine.")
log=temp/"without-agreement.log"
assert run("msiexec","/i",msi,"/qn","/norestart","/lv",log)==1603
assert not exe.exists()
print("Installation without agreement was refused.",flush=True)
wizard(subprocess.Popen(["msiexec","/i",str(msi),"/l*v",str(temp/"clean.log")]))
stop_app()
assert run("msiexec","/x",msi,"/qn","/norestart")==0 and not exe.exists()
old=temp/"previous.msi"
urllib.request.urlretrieve("https://github.com/opokugen/softbill-desktop-releases/releases/download/v1.2.0/SoftBill-1.2.0-Windows-x64.msi",old)
with old.open("rb") as stream:
    assert hashlib.file_digest(stream,"sha256").hexdigest()=="dc132eac48874a2cd4b85ce5e744b67d088d716624735ec3aa05c619b6e2c67a"
assert run("msiexec","/i",old,"/qn","/norestart")==0
wizard(subprocess.Popen([str(wrapper)]))
ver=subprocess.check_output(["powershell","-NoProfile","-Command","(Get-Item -LiteralPath \""+str(exe)+"\").VersionInfo.ProductVersion"],text=True).strip()
assert ver.startswith(Path("version.txt").read_text().strip()),ver
stop_app()
os.startfile(str(shortcut))
wait(app_window,90)
print("Verified 1.2.0 MSI -> current via the updater EXE and a second launch from the Start menu.",flush=True)

stop_app()
subprocess.Popen([str(exe), "--remote-debugging-port=9449", "--remote-debugging-address=127.0.0.1"])
try:
    subprocess.run(["node", "tests/windows-about.mjs"], check=True)
finally:
    stop_app()
