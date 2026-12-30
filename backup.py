#!/usr/bin/python3 -I
"""Root-owned, argument-free backup gate for a verified SQLite installation."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import tarfile
import tempfile


def snapshot(root, settings, destination):
    release = (root / "current").resolve(strict=True)
    if release.parent != root / "releases":
        raise ValueError("Unrecognized active release")
    source = Path(settings["sqlite"])
    environment = Path(settings["environment"])
    extra = [Path(p) for p in settings["config"]]
    for path in [source, environment, *extra]:
        if not path.is_absolute() or not path.is_file() or path.is_symlink():
            raise ValueError("Check backup paths")
    if not extra or not (root / "uploads").is_dir() or (root / "uploads").is_symlink():
        raise ValueError("Missing config or persistent upload root")
    destination.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix="before-release-", dir=destination))
    db = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
    copy = sqlite3.connect(target / "shop.db")
    try:
        db.backup(copy)
        if copy.execute("pragma quick_check").fetchone() != ("ok",):
            raise ValueError("Invalid snapshot")
        copy.execute("select id from records limit 1")
    finally:
        copy.close()
        db.close()
    with tarfile.open(target / "state.tar", "x", dereference=False) as archive:
        archive.add(release, "release")
        archive.add(root / "uploads", "uploads")
        archive.add(environment, "configuration/app.env")
        for i, path in enumerate(extra):
            archive.add(path, "configuration/" + str(i) + "-" + path.name)
    with tarfile.open(target / "state.tar") as archive:
        for member in ("release/backend/server.mjs", "configuration/app.env", "uploads"):
            archive.getmember(member)
    (target / "complete").write_text(release.name)


if __name__ == "__main__":
    if os.getuid() != 0 or len(sys.argv) != 1:
        raise SystemExit(1)
    os.umask(0o077)
    settings = Path("/etc/fixtrix/backup.json")
    if settings.is_symlink() or settings.stat().st_uid or settings.stat().st_mode & 0o077:
        raise SystemExit("Unsafe backup settings permissions")
    snapshot(Path("/var/www/mbbrep"), json.loads(settings.read_text()), Path("/var/backups/fixtrix"))
