"""Synthetic release test. No real service, database or SSH connection."""
import hashlib
import io
import os
from pathlib import Path
import sqlite3
import tarfile
import tempfile
from unittest.mock import patch
import backup
import receive


with tempfile.TemporaryDirectory() as workspace:
    root = Path(workspace).resolve()
    old = root / "releases" / "original"
    (old / "backend").mkdir(parents=True)
    (old / "backend/server.mjs").write_text("original")
    (root / "current").symlink_to(old)
    (root / "uploads").mkdir()
    file = root / "uploads/sample.webp"
    file.write_bytes(b"preserve")
    env = root / "sample.env"
    env.write_text("TEST_MODE=yes")
    data = root / "shop.db"
    db = sqlite3.connect(data)
    db.execute("CREATE TABLE records(id TEXT)")
    db.execute("INSERT INTO records VALUES ('test')")
    db.commit()
    db.close()
    settings = {"sqlite": str(data), "environment": str(env), "config": [str(env)]}
    backup.snapshot(root, settings, root / "copies")
    target = next((root / "copies").iterdir())
    assert (target / "complete").exists()
    db = sqlite3.connect(target / "shop.db")
    assert db.execute("SELECT id FROM records").fetchone() == ("test",)
    db.close()
    with tarfile.open(target / "state.tar") as archive:
        assert archive.extractfile("uploads/sample.webp").read() == b"preserve"
    package = io.BytesIO()
    with tarfile.open(fileobj=package, mode="w:gz") as archive:
        for name in receive.FILES | {"frontend/dist/index.html", "frontend/dist/customer.html"}:
            archive.add(old / "backend/server.mjs", name)
    digest = hashlib.sha256(package.getvalue()).hexdigest()
    with patch.object(receive, "ROOT", root), patch.dict(os.environ, {"SSH_ORIGINAL_COMMAND": "promote " + digest + " release" + ("-" + "a"*40)*3}), \
         patch("pwd.getpwuid") as account, patch.object(receive, "readiness", return_value=[]), \
         patch("sys.argv", ["receive.py", "actions"]), patch("os.getuid", return_value=1001), patch("sys.stdin") as stdin, patch("subprocess.run") as run, \
         patch("time.sleep"), patch.object(receive, "healthy", side_effect=ValueError("simulated failure")):
        account.return_value.pw_name = "fixtrix-deploy"
        with patch("sys.argv", ["receive.py", "verify-only"]):
            try:
                receive.main()
            except SystemExit as exc:
                assert "Verification only" in str(exc)
            else:
                raise AssertionError("Operator key must never promote")
            with patch.dict(os.environ, {"SSH_ORIGINAL_COMMAND": "verify"}):
                receive.main()
        run.assert_not_called()
        from unittest.mock import MagicMock
        responder = MagicMock()
        responder.return_value.__enter__.return_value.read.return_value = b"Admin Login"
        receive.urlopen = responder
        stdin.buffer = io.BytesIO(package.getvalue())
        try:
            receive.main()
        except SystemExit as exc:
            assert "Previous target restored" in str(exc)
        else:
            raise AssertionError("Failed health check must stop deployment")
        calls = [call.args[0][-1] for call in run.call_args_list]
        assert calls[-3:] == ["/usr/local/sbin/fixtrix-backup", "fixtrix-backend", "fixtrix-backend"]
        assert (root / "current").resolve() == old
        assert file.read_bytes() == b"preserve"
print("Synthetic SQLite backup, upload retention and rollback passed")
