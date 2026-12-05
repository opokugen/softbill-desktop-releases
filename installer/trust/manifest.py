"""Generate the signed channel metadata from the exact artifacts produced by both native jobs."""
import hashlib
import json
import sys
from pathlib import Path
out=Path(sys.argv[1]);v=sys.argv[2]
names=[f"SoftBill-{v}-{suffix}" for suffix in ("Mac-Update.zip","Windows-x64.msi","Mac-Apple-Silicon.zip","Windows-x64-Setup.exe")]
manifest={"schema":1,"version":v,"files":{}}
for file in names:
    f=out/file
    with f.open("rb") as stream:checksum=hashlib.file_digest(stream,"sha256").hexdigest()
    manifest["files"][file]={"sha256":checksum,"bytes":f.stat().st_size}
(out/"desktop-update.json").write_text(json.dumps(manifest,sort_keys=True,indent=2)+"\n")
