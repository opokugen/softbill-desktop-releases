"""Recover the previously released, verified desktop app (public app assets only)."""
import hashlib
import os
import shutil
import urllib.request
import zipfile
from pathlib import Path

BASE_NAME = "SoftBill-1.2.0-Mac-Apple-Silicon.zip"
EXPECTED = "b7642fb0756544ebc283ce184401b7c78419132f48438780ef24ea4fa5fc6bd4"
SOURCE = "https://github.com/opokugen/softbill-desktop-releases/releases/download/v1.2.0/"
work = Path("work")
work.mkdir(exist_ok=True)
archive = Path(os.environ.get("SOFTBILL_BASE_ZIP", work / BASE_NAME))
if not archive.exists():
    with urllib.request.urlopen(SOURCE + BASE_NAME, timeout=90) as res, archive.open("wb") as f:
        shutil.copyfileobj(res, f)
with archive.open("rb") as f:
    if hashlib.file_digest(f, "sha256").hexdigest() != EXPECTED:
        raise SystemExit("Previous release SHA-256 mismatch.")
with zipfile.ZipFile(archive) as release:
    for file, name in (("app.asar", "original.asar"), ("electron.icns", "SoftBill.icns"), ("Credits.rtf", "Credits.rtf")):
        with release.open("SoftBill.app/Contents/Resources/" + file) as src, (work/name).open("wb") as dest:
            shutil.copyfileobj(src, dest)
