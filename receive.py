"""Forced SSH command for a prepared, non-root FIXTRIX release account."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import pwd
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.request import Request, urlopen

ROOT = Path("/var/www/mbbrep")
LIMIT = 32 * 1024 * 1024
FILES = {"RELEASE", "backend/mobile.mjs", "backend/seo.mjs", "backend/server.mjs", "backend/media.mjs", "backend/rider.html", "backend/package.json",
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


def healthy(expected):
    subprocess.run(["systemctl", "is-active", "--quiet", "fixtrix-backend"], check=True)
    for base in ("http://127.0.0.1:4100", "https://fixtrix.net"):
        with urlopen(base + "/healthz", timeout=8) as response:
            if json.load(response) != {"ok": True, "release": expected}:
                raise ValueError("Unexpected running revision")
        for route, marker in [("/", b"FIXTRIX"), ("/admin", b"Admin Login"), ("/booking", b"Repair description (optional)"),
                              ("/sitemap.xml", b"<urlset"), ("/robots.txt", b"Sitemap:"), ("/rider", b"<html")]:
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


def readiness():
    problems = []
    if not (ROOT / "current").is_symlink() or not (ROOT / "current/backend/server.mjs").is_file():
        problems.append("release-layout")
    if not all(os.access(d, os.W_OK) for d in [ROOT, ROOT / "releases"]):
        problems.append("release-permissions")
    for key, expected in [("WorkingDirectory", str(ROOT / "current/backend")), ("User", None)]:
        value = subprocess.check_output(["systemctl", "show", "fixtrix-backend", "-p", key, "--value"], text=True).strip()
        if (expected and value != expected) or (not expected and value in ("", "0", "root", "fixtrix-deploy")):
            problems.append("service-" + key)
    for name, command in [("backup", ["/usr/local/sbin/fixtrix-backup"]),
                          ("restart", ["/usr/bin/systemctl", "restart", "fixtrix-backend"])]:
        if not os.access(command[0], os.X_OK) or subprocess.run(
                ["sudo", "-n", "-l", *command], stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL).returncode:
            problems.append(name)
    return problems


def main():
    import fcntl
    if pwd.getpwuid(os.getuid()).pw_name != "fixtrix-deploy":
        raise SystemExit("Wrong deployment account")
    request = os.getenv("SSH_ORIGINAL_COMMAND", "")
    if request == "verify":
        print("fixtrix-deploy receiver authenticated")
        issues = readiness()
        if issues:
            raise SystemExit("Setup required: " + ", ".join(issues))
        print("Receiver ready")
        return
    if sys.argv[1:] != ["actions"]:
        raise SystemExit("Verification only")
    command = re.fullmatch(r"promote ([a-f0-9]{64}) (release(?:-[a-f0-9]{40}){3})", os.getenv("SSH_ORIGINAL_COMMAND", ""))
    current = ROOT / "current"
    if not command or not os.getuid() or not current.is_symlink() or readiness():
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
    if (stage / "RELEASE").read_text().strip() != command[2]:
        raise ValueError("Wrong release manifest")
    if (old / "RELEASE").is_file() and (old / "RELEASE").read_text().strip() == command[2]:
        healthy(command[2])
        return
    subprocess.run(["npm", "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"],
                   cwd=stage / "backend", check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run(["node", "--check", "server.mjs"], cwd=stage / "backend", check=True)
    stage.chmod(0o755)
    # A failed or missing privileged backup must leave the active release alone.
    subprocess.run(["sudo", "-n", "/usr/local/sbin/fixtrix-backup"], check=True)
    switch("previous", old)
    try:
        switch("current", stage)
        restart()
        for attempt in range(6):
            try:
                healthy(command[2])
                return
            except Exception:
                if attempt == 5:
                    raise
                time.sleep(3)
    except BaseException:
        switch("current", old)
        restart()
        for _ in range(12):
            try:
                with urlopen("http://127.0.0.1:4100/admin", timeout=3) as response:
                    if b"Admin Login" in response.read():
                        raise SystemExit("Release failed. Previous target restored and login responded.")
            except (OSError, ValueError):
                pass
            time.sleep(2)
        raise SystemExit("Previous target restored but service health failed. Operator required.")


def install_access():
    """One-time Virtualizor enrollment. No service changes or release privileges."""
    if os.getuid() != 0:
        raise SystemExit("Open the CloudOnFire Virtualizor administrator web console for access enrollment")
    name = "fixtrix-deploy"
    host = subprocess.check_output(["ssh-keygen", "-lf", "/etc/ssh/ssh_host_ed25519_key.pub"], text=True)
    if host.split()[1] != "SHA256:TB+bSmR0PoHgxISGJE+4PhDeB4FpvJojtXQy1gpmgK4":
        raise SystemExit("Unexpected SSH host fingerprint. No changes made.")
    subprocess.run(["/usr/sbin/sshd", "-t"], check=True)
    try:
        account = pwd.getpwnam(name)
        print("Account already exists")
    except KeyError:
        print("Deployment account was missing")
        subprocess.run(["useradd", "--create-home", "--shell", "/bin/sh", name], check=True)
        account = pwd.getpwnam(name)
    home = Path(account.pw_dir)
    if (home != Path("/home/fixtrix-deploy") or account.pw_uid < 1000 or
            account.pw_shell not in ("/bin/bash", "/bin/sh") or
            set(os.getgrouplist(name, account.pw_gid)) != {account.pw_gid} or
            account.pw_gid < 1000 or home.resolve() != home or not home.is_dir() or
            home.stat().st_uid not in (0, account.pw_uid) or home.stat().st_mode & 0o022):
        raise SystemExit("Existing account needs isolation. Access settings unchanged.")
    config = subprocess.check_output(["/usr/sbin/sshd", "-T", "-C",
        "user=fixtrix-deploy,host=localhost,addr=127.0.0.1"], text=True)
    for k in ("pubkeyauthentication", "authorizedkeysfile", "authenticationmethods", "allowusers", "denyusers"):
        for line in config.splitlines():
            if line.startswith(k + " "):
                print(k, line[len(k)+1:] if k not in ("allowusers", "denyusers") else "configured")
    if "pubkeyauthentication yes" not in config or ".ssh/authorized_keys" not in config:
        raise SystemExit("Nonstandard sshd configuration. No keys installed.")
    keys = {
        "verify-only": "AAAAC3NzaC1lZDI1NTE5AAAAIKnM+ubW+m50A1uH9JJ5Oj3EZwfcEbzilCei9CGN8q+v",
        "actions": "AAAAC3NzaC1lZDI1NTE5AAAAIOKYY56UmrslQfJaVxwxci/GUUIlLFZthEw1+p/QjhWG",
    }
    dest = Path("/usr/local/libexec/fixtrix-receive.py")
    lines = [f'restrict,command="/usr/bin/python3 -I {dest} {role}" ssh-ed25519 {key} {role}' for role,key in keys.items()]
    ssh = home / ".ssh"
    auth = ssh / "authorized_keys"
    if ssh.is_symlink() or auth.is_symlink() or (ssh / "authorized_keys2").exists():
        raise SystemExit("Nonstandard SSH paths. Stopped safely.")
    previous = auth.read_text() if auth.exists() else ""
    for role,key in keys.items():
        print(role, "already present" if key in previous else "key missing")
    if any(line.strip() and not line.startswith("#") and line not in lines for line in previous.splitlines()):
        raise SystemExit("Existing key entries preserved. Review this account before changing its access.")
    dest.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
    if dest.is_symlink() or dest.parent.stat().st_uid or dest.parent.stat().st_mode & 0o022:
        raise SystemExit("Unsafe receiver location")
    with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
        tmp.write(Path(__file__).read_bytes())
        os.fchmod(tmp.fileno(), 0o755)
    os.replace(tmp.name, dest)
    ssh.mkdir(mode=0o700, exist_ok=True)
    os.chown(ssh, account.pw_uid, account.pw_gid)
    ssh.chmod(0o700)
    with tempfile.NamedTemporaryFile("w", dir=ssh, delete=False) as tmp:
        tmp.write("\n".join(lines) + "\n")
        os.fchmod(tmp.fileno(), 0o600)
        os.fchown(tmp.fileno(), account.pw_uid, account.pw_gid)
    os.replace(tmp.name, auth)
    print("Restricted keys installed. No service restart or sudo grant.")
    command = ["runuser", "-u", name, "--", "env", "SSH_ORIGINAL_COMMAND=verify",
               "/usr/bin/python3", "-I", str(dest), "verify-only"]
    subprocess.run(command, check=False)


if __name__ == "__main__":
    if sys.argv[1:] == ["--install-access"]:
        install_access()
    else:
        main()
