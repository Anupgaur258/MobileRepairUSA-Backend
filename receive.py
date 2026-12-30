"""Forced SSH command for a prepared, non-root FIXTRIX release account."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.request import Request, urlopen

ROOT = Path("/var/www/mbbrep")
LIMIT = 32 * 1024 * 1024
FILES = {"backend/server.mjs", "backend/media.mjs", "backend/rider.html", "backend/package.json",
         "backend/package-lock.json", "admin/index.html"}


def unpack(blob, target):
    remaining = LIMIT
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r|gz") as archive:
        for entry in archive:
            if entry.isdir():
                continue
            name = entry.name
            if not entry.isfile() or (name not in FILES and not re.fullmatch(
                    r"frontend/dist/(?:[\w-]+/)*[\w-]+\.(?:html|svg|js|css|png|jpg|woff2)", name)):
                raise ValueError("Unexpected release member")
            remaining -= entry.size
            if remaining < 0:
                raise ValueError("Release too large")
            path = target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as output:
                output.write(archive.extractfile(entry).read())
    for name in FILES | {"frontend/dist/index.html", "frontend/dist/customer.html"}:
        if not (target / name).stat().st_size:
            raise ValueError("Empty file")


def switch(link, target):
    pending = ROOT / (link + ".new")
    pending.symlink_to(target)
    pending.replace(ROOT / link)


def restart():
    subprocess.run(["sudo", "-n", "/usr/bin/systemctl", "restart", "fixtrix-backend"], check=True)


def healthy():
    subprocess.run(["systemctl", "is-active", "--quiet", "fixtrix-backend"], check=True)
    for base in ("http://127.0.0.1:4100", "https://fixtrix.net"):
        for route, marker in [("/admin", b"Admin Login"), ("/booking", b"Repair description (optional)"),
                              ("/rider", b"<html")]:
            with urlopen(base + route, timeout=8) as response:
                body = response.read()
                if marker not in body or (route == "/booking" and b"#admin" in body):
                    raise ValueError("Stale page")
        request = Request(base + "/api", data=b'{"action":"state"}',
                          headers={"Content-Type": "application/json", "Origin": "https://fixtrix.net"})
        with urlopen(request, timeout=8) as response:
            state = json.load(response)
            if state.get("staff") or "jobs" in state or not all(
                    isinstance(state.get(k), list) for k in ("services", "slots")):
                raise ValueError("Invalid anonymous state")


def main():
    import fcntl
    command = re.fullmatch(r"promote ([a-f0-9]{64})", os.getenv("SSH_ORIGINAL_COMMAND", ""))
    current = ROOT / "current"
    if not command or not os.getuid() or not current.is_symlink():
        raise SystemExit("Unprepared host or invalid request")
    with (ROOT / "releases/.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        promote(command, current)


def promote(command, current):
    old = current.resolve(strict=True)
    if old.parent != ROOT / "releases" or not (old / "backend/server.mjs").is_file():
        raise SystemExit("Missing rollback target")
    blob = sys.stdin.buffer.read(LIMIT + 1)
    if len(blob) > LIMIT or hashlib.sha256(blob).hexdigest() != command[1]:
        raise SystemExit("Invalid archive")
    os.umask(0o022)
    stage = Path(tempfile.mkdtemp(dir=old.parent, prefix="release-"))
    unpack(blob, stage)
    subprocess.run(["npm", "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"],
                   cwd=stage / "backend", check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    stage.chmod(0o755)
    # A failed or missing privileged backup must leave the active release alone.
    subprocess.run(["sudo", "-n", "/usr/local/sbin/fixtrix-backup"], check=True)
    switch("previous", old)
    try:
        switch("current", stage)
        restart()
        for attempt in range(6):
            try:
                healthy()
                return
            except Exception:
                if attempt == 5:
                    raise
                time.sleep(3)
    except BaseException:
        switch("current", old)
        restart()
        raise SystemExit("Release failed. Previous target restored. Verify health.")


if __name__ == "__main__":
    main()
