import tempfile
from pathlib import Path

import pytest


@pytest.fixture
def isolated_storage(monkeypatch):
    """Give each storage test a private, self-cleaning directory inside the workspace."""
    temporary_root = Path(__file__).resolve().parents[1] / ".test-tmp"
    temporary_root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="cosmos-test-", dir=temporary_root) as directory:
        monkeypatch.setenv("COSMOS_DB_PATH", str(Path(directory) / "cosmos.sqlite3"))
        monkeypatch.setenv("COSMOS_DOCUMENTS_DIR", str(Path(directory) / "uploads"))
        yield Path(directory)
