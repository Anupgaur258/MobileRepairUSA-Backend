"""Read-only pre-migration inspection. Never print code, customer records or environment values."""
import difflib
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path("/var/www/mbbrep")
BASE = "c40160e35079f6cd018dad8b828e0e7803cbafd6"
DIGEST = "85d8a4ec0ed7c79ec40b8a37065a5065a7844829a861b0d4e62068c56ede12b2"


def compare(original, current):
    if hashlib.sha256(original).hexdigest() != DIGEST:
        raise ValueError("Baseline mismatch")
    a, b = original.splitlines(), current.splitlines()
    changes = [(i+1, j-i, y-x) for kind, i, j, x, y in
               difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes() if kind != "equal"]
    normalized = [line.replace(b"../Frontend/", b"../frontend/").replace(b"../Admin/", b"../admin/") for line in a]
    print("server SHA256", hashlib.sha256(current).hexdigest())
    print("Changes (baseline line, removed, added)", changes)
    print("Classification:", "unchanged" if current == original else "line endings only" if a == b
          else "only lowercase frontend/admin paths" if normalized == b else "custom edits require private review")
    print("Explicit health route in file:", b"/healthz" in current)


def inspect():
    if os.geteuid() != 0:
        raise SystemExit("Use the YearlyVM administrator console")
    backend = ROOT / "backend"
    def git(*args):
        return subprocess.check_output(["/usr/bin/git", "--no-replace-objects", "-c", "safe.directory="+str(backend),
                                        "-C", str(backend), *args], stderr=subprocess.DEVNULL)
    if git("rev-parse", "HEAD").strip() != BASE.encode():
        raise SystemExit("Unexpected backend HEAD. Stop for review.")
    print("Backend", BASE)
    compare(git("show", BASE+":server.mjs"), (backend / "server.mjs").read_bytes())
    def unit(prop):
        return subprocess.check_output(["/usr/bin/systemctl", "show", "fixtrix-backend", "-p", prop, "--value"], text=True).strip()
    proc = Path("/proc") / str(int(unit("MainPID")))
    print("Service uid", proc.stat().st_uid, "expected cwd", (proc / "cwd").resolve() == backend)
    print("Current symlink", (ROOT / "current").is_symlink(), "free MiB", shutil.disk_usage(ROOT).free // 1048576)
    envfile = backend / ".env"
    print("Environment mode", oct(envfile.stat().st_mode & 0o777), "symlink", envfile.is_symlink())
    keys = {s.split(b"=",1)[0].strip() for s in envfile.read_bytes().splitlines()
            if b"=" in s and s.partition(b"=")[2].strip() not in (b"",b'""',b"''")}
    keys.update(s.split(b"=",1)[0] for s in (proc / "environ").read_bytes().split(b"\0") if s.partition(b"=")[2])
    for key in "MONGODB_URI DATA_DIR UPLOAD_DIR STRIPE_KEY STRIPE_WEBHOOK_SECRET TWILIO_SID TWILIO_TOKEN TWILIO_VERIFY_SID SMS_FROM RESEND_KEY EMAIL_FROM".split():
        print(key, "present" if key.encode() in keys else "absent")
    handles = set()
    for fd in (proc / "fd").iterdir():
        try:
            handles.add(Path(os.readlink(fd)))
        except FileNotFoundError:
            continue
    known = backend / "data/shop.db"
    print("Open backend/data/shop.db:", known in handles)
    print("Other open database candidates:", sum(p != known and p.suffix in (".db",".sqlite",".sqlite3") for p in handles))
    if known in handles:
        with known.open("rb") as stream:
            print("SQLite header confirmed:", stream.read(16) == b"SQLite format 3\0")
    for p in (ROOT / "uploads", backend / "uploads", backend / "data/uploads", ROOT / "frontend/public/uploads"):
        print(str(p), "exists" if p.exists() else "missing", "symlink", p.is_symlink())
    print("Inspection only. No application files, accounts or services changed.")


if __name__ == "__main__":
    try:
        inspect()
    except Exception as error:
        sys.exit("Inspection stopped safely: " + type(error).__name__)
